// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Err, Ok, Result } from "ts-results-es"
import { BinaryFeatureKind, getBinaryCodecFeatureKind } from "./BinaryFeatureKind.js"
import {
    BinaryOptions,
    BufferLike,
    EClass,
    EDataType,
    EDecoder,
    EDiagnosticImpl,
    EFactory,
    EList,
    EObject,
    EObjectInternal,
    EPackage,
    EResource,
    EStructuralFeature,
    ExtensionCodec,
    getEcorePackage,
    getPackageRegistry,
    getRegistryFactory,
    ImmutableEList,
    isEAttribute,
    isEClass,
    isEPackage,
    isEReference,
    ReadableStreamLike,
    URI
} from "./internal.js"
import { Decoder } from "./msgpack/Decoder.js"
import { checkSuperTypes } from "./SuperTypesCycle.js"
import { ensureAsyncIterable } from "./utils/Stream.js"
import { ensureUint8Array } from "./utils/TypedArray.js"

function arraysAreEqual(a: Uint8Array, b: Uint8Array) {
    if (a.byteLength !== b.byteLength) return false
    return a.every((val, i) => val === b[i])
}

const binaryVersion = 0
const extendedMetaData = "http:///org/eclipse/emf/ecore/util/ExtendedMetaData"

const binarySignature = Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10])

// the data records are filled once built
class PackageData {
    ePackage!: EPackage
    // the factory the package registry chose for the classes of the package
    eFactory!: EFactory
    eClassData!: ClassData[]
}

class ClassData {
    eClass!: EClass
    eFactory!: EFactory
    featureData!: FeatureData[]
}

// givesBigInt tells whether eFactory gives the values of eDataType as bigint, by converting a zero: the
// factory decides the type of the values (Ecore's ELong is a number, a dynamic int64 a bigint)
function givesBigInt(eFactory: EFactory, eDataType: EDataType): boolean {
    try {
        return typeof eFactory.createFromString(eDataType, "0") === "bigint"
    } catch {
        return false
    }
}

class FeatureData {
    featureID!: number
    eFeature!: EStructuralFeature
    featureKind!: BinaryFeatureKind | null
    eFactory!: EFactory
    eDataType!: EDataType
    // whether the factory gives the values of the data type as bigint (int64, long, java.lang.Long,
    // java.math.BigInteger of a dynamic package): a number is then decoded as an exact bigint
    isBigInt = false
    // the class of the objects of a reference, null for any object
    eClass: EClass | null = null
}

type BufferDecoder = ArrayLike<number> | BufferSource

export class BinaryDecoder implements EDecoder {
    private _resource: EResource
    // set by setBuffer
    private _decoder!: Decoder
    private _objects: EObject[] = []
    private _packageData: PackageData[] = []
    private _baseURI: URI | null
    private _uris: (URI | null)[] = []
    private _enumLiterals: string[] = []
    private _extensionCodec: ExtensionCodec
    private _depth = 0
    // the ids of the objects decoded, set in the id manager once the decoding succeeded (soft.ts
    // audit C13)
    private _objectIDs: [EObject, any][] = []
    private _maxDepth = BinaryOptions.BINARY_DEFAULT_MAX_DEPTH
    // whether a package missing from the registry may be loaded from the uri the input names
    private _loadPackages = true

    constructor(eContext: EResource, options?: Map<string, any>) {
        this._resource = eContext
        this._baseURI = this._resource.getURI()
        this._extensionCodec = options?.get(BinaryOptions.BINARY_OPTION_CODEC_EXTENSION)
        const maxDepth = options?.get(BinaryOptions.BINARY_OPTION_MAX_DEPTH)
        if (Number.isInteger(maxDepth) && maxDepth > 0) {
            this._maxDepth = maxDepth
        }
        this._loadPackages = options?.get(BinaryOptions.BINARY_OPTION_NO_PACKAGE_LOADING) !== true
    }

    decode(buffer: BufferLike): Result<EResource, Error> {
        try {
            this.setBuffer(buffer as BufferDecoder)
            this.decodeResource()
            return Ok(this._resource)
        } catch (e) {
            return Err(this.addError(e))
        }
    }

    decodeObject(buffer: BufferLike): Result<EObject, Error> {
        try {
            this.setBuffer(buffer as BufferDecoder)
            this.decodeSignature()
            this.decodeVersion()
            return Ok(this.decodeRootEObject())
        } catch (e) {
            return Err(e as Error)
        }
    }

    async decodeAsync(streamLike: ReadableStreamLike<BufferLike>): Promise<EResource> {
        // convert stream to buffer
        const buffer = await this.getBuffer(streamLike)
        try {
            // set decoder buffer
            this.setBuffer(buffer)
            // decode
            this.decodeResource()
            return this._resource
        } catch (e) {
            throw this.addError(e)
        }
    }

    private decodeResource() {
        this.resetTables()
        this.decodeSignature()
        this.decodeVersion()

        // objects
        const size = this.decodeSize()
        const objects: EObject[] = []
        const roots = new Set<EObject>()
        for (let i = 0; i < size; i++) {
            // the encoder writes each root once, and no null: a null root was added to the contents, a
            // root given twice was added once (soft.go audit G08)
            const object = this.decodeEObject()
            if (!object) {
                throw new Error(`invalid root ${i}: a resource holds no null`)
            }
            if (roots.has(object)) {
                throw new Error(`invalid root ${i}: an object of class '${object.eClass().getName()}' is already a root`)
            }
            roots.add(object)
            objects.push(object)
        }
        // an invalid model, a class among its own super types, is an error: the resource stays empty
        const err = checkSuperTypes(this._objects)
        if (err) {
            throw err
        }

        // add objects to resource
        this.setObjectIDs()
        this._resource.eContents().addAll(new ImmutableEList(objects))
    }

    // resetTables forgets the objects, packages, uris and enum literals of a previous decoding: a
    // resource is encoded from scratch (soft.ts audit C09). decodeObject keeps them.
    private resetTables() {
        this._objects = []
        this._packageData = []
        this._uris = []
        this._enumLiterals = []
    }

    // setObjectIDs sets the ids of the objects decoded in the id manager: a failed decoding left the
    // ids of objects in no resource (soft.ts audit C13)
    private setObjectIDs() {
        const objectIDManager = this._resource.getObjectIDManager()
        if (objectIDManager) {
            for (const [eObject, id] of this._objectIDs) {
                objectIDManager.setID(eObject, id)
            }
        }
        this._objectIDs = []
    }

    // addError adds the failure of the decoding to the errors of the resource, and returns the
    // diagnostic added: it is what decode and decodeAsync fail with, as the xml decoder, so that the
    // resource tells a failure of the document, in its errors, from one of its stream (soft.ts audit B07)
    private addError(e: unknown): EDiagnosticImpl {
        const uri = this._resource.getURI()
        const diagnostic = new EDiagnosticImpl(e instanceof Error ? e.message : String(e), uri ? uri.toString() : "", -1, -1)
        this._resource.getErrors().add(diagnostic)
        return diagnostic
    }

    async decodeObjectAsync(streamLike: ReadableStreamLike<BufferLike>): Promise<EObject> {
        // convert stream to buffer
        const buffer = await this.getBuffer(streamLike)
        // set decoder buffer
        this.setBuffer(buffer)
        // decode
        this.decodeSignature()
        this.decodeVersion()
        return this.decodeRootEObject()
    }

    // decodeRootEObject decodes the object of decodeObject: an error if the super types of a class
    // decoded now lead to a cycle (the classes decoded before have their super types already)
    private decodeRootEObject(): EObject {
        const decoded = this._objects.length
        // the encoder writes no null root object
        const eObject = this.decodeEObject()!
        const err = checkSuperTypes(this._objects.slice(decoded))
        if (err) {
            throw err
        }
        this.setObjectIDs()
        return eObject
    }

    private async getBuffer(streamLike: ReadableStreamLike<BufferLike>): Promise<Uint8Array> {
        // retrieve all stream arrays
        const arrays: Uint8Array[] = []
        const iterable = ensureAsyncIterable(streamLike)
        for await (const bufferLike of iterable) {
            arrays.push(ensureUint8Array(bufferLike))
        }

        // concat arrays to buffer
        const bufferLength = arrays.reduce((total, array) => total + array.byteLength, 0)
        const buffer = new Uint8Array(bufferLength)
        let offset = 0
        arrays.forEach((array) => {
            buffer.set(array, offset)
            offset += array.length
        })
        return buffer
    }

    private setBuffer(buffer: ArrayLike<number> | BufferSource): void {
        this._decoder = new Decoder(buffer, { extensionCodec: this._extensionCodec })
        this._objectIDs = []
    }

    private decodeSignature() {
        // a nil signature fails in arraysAreEqual, as before
        const signature = this.decodeBytes()!
        if (!arraysAreEqual(signature, binarySignature)) {
            throw Error("Invalid signature for a binary EMF serialization")
        }
    }

    private decodeVersion() {
        const version = this.decodeNumber()
        if (version != binaryVersion) {
            throw Error("Invalid version for a binary EMF serialization")
        }
    }

    private decodeEObject(): EObject | null {
        const id = this.decodeInt("object id")
        if (id == -1) {
            return null
        } else if (id < -1 || id > this._objects.length) {
            // the objects are numbered in the order they are encoded
            throw new Error(`invalid object id ${id}`)
        } else if (this._objects.length == id) {
            // a new object is decoded inside the one that refers to it first
            if (this._depth >= this._maxDepth) {
                throw new Error(`invalid object ${id}: nested deeper than ${this._maxDepth} objects`)
            }
            this._depth++
            try {
                return this.decodeNewEObject()
            } finally {
                this._depth--
            }
        } else {
            return this._objects[id]
        }
    }

    private decodeNewEObject(): EObject {
        const eClassData = this.decodeClass()
        const eClass = eClassData.eClass
        if (eClass.isAbstract() || eClass.isInterface()) {
            throw new Error(`invalid object ${this._objects.length}: its class '${eClass.getName()}' is abstract`)
        }
        const eObject = eClassData.eFactory.create(eClassData.eClass) as EObjectInternal
        let featureID = this.decodeInt("feature id") - 1

        if (featureID == -3) {
            // proxy object
            const eProxyURI = this.decodeURI()
            eObject.eSetProxyURI(eProxyURI)
            featureID = this.decodeInt("feature id") - 1
        }
        this._objects.push(eObject)

        if (featureID == -2) {
            // object id attribute
            this._objectIDs.push([eObject, this.decodeAny()])
            featureID = this.decodeInt("feature id") - 1
        }
        for (; featureID != -1; featureID = this.decodeInt("feature id") - 1) {
            if (featureID < 0) {
                throw new Error(`invalid feature id ${featureID}`)
            }
            // the feature data are indexed by the id of the feature in the encoder
            let eFeatureData = eClassData.featureData[featureID]
            if (!eFeatureData) {
                eFeatureData = this.newFeatureData(eClassData)
                eClassData.featureData[featureID] = eFeatureData
            }
            this.decodeFeatureValue(eObject, eFeatureData)
        }
        return eObject
    }

    // decodeReferencedObject decodes an object set in the reference of featureData: an object of
    // another class is an error, it was set in the reference or broke the object (soft.go audit G05)
    private decodeReferencedObject(featureData: FeatureData): EObject | null {
        const eObject = this.decodeEObject()
        const eClass = featureData.eClass
        if (eObject && eClass && !isOfType(eObject.eClass(), eClass)) {
            throw new Error(
                `invalid value of feature '${featureData.eFeature.getName()}': an object of class '${eObject.eClass().getName()}' is not a '${eClass.getName()}'`
            )
        }
        return eObject
    }

    private decodeEObjects(list: EList<EObject>, featureData: FeatureData) {
        const size = this.decodeSize()
        const objects: EObject[] = []
        for (let i = 0; i < size; i++) {
            const eObject = this.decodeReferencedObject(featureData)
            if (!eObject) {
                // the encoder writes no null in a list (soft.go audit G05)
                throw new Error(`invalid value of feature '${featureData.eFeature.getName()}': a list holds no null`)
            }
            objects.push(eObject)
        }

        // If the list is empty, we need to add all the objects,
        // otherwise, the reference is bidirectional and the list is at least partially populated.
        const existingSize = list.size()
        if (existingSize == 0) {
            list.addAll(new ImmutableEList<EObject>(objects))
        } else {
            const indices = new Array(existingSize)
            const existingObjects: (EObject | null)[] = [...list.toArray()]
            let duplicateCount = 0
            LOOP: for (let i = 0; i < size; i++) {
                const o = objects[i]
                let count = duplicateCount
                for (let j = 0; j < existingSize; j++) {
                    const existing = existingObjects[j]
                    if (existing == o) {
                        if (duplicateCount != count) {
                            list.moveTo(count, duplicateCount)
                        }
                        indices[duplicateCount] = i
                        duplicateCount++
                        existingObjects[j] = null
                        continue LOOP
                    } else if (existing) {
                        count++
                    }
                }
                objects[i - duplicateCount] = o
            }
            // the encoder writes the whole list: the values the opposites put in it are all in it. A
            // list given twice for an object, or with other values, is refused (audit G04)
            if (duplicateCount != existingSize) {
                throw new Error(`invalid list: ${existingSize - duplicateCount} of its ${existingSize} values are not in the input`)
            }

            // the new objects go before the duplicates, as in EMF's BinaryResourceImpl, so that the
            // moves below put every duplicate at its encoded position
            const newCount = size - duplicateCount
            list.insertAll(0, new ImmutableEList<EObject>(objects.slice(0, newCount)))
            for (let i = 0; i < duplicateCount; i++) {
                const newPosition = indices[i]
                const oldPosition = newCount + i
                if (newPosition != oldPosition && newPosition < list.size() && oldPosition < list.size()) {
                    list.moveTo(oldPosition, newPosition)
                }
            }
        }
    }

    private decodeClass(): ClassData {
        const ePackageData = this.decodePackage()
        const id = this.decodeInt("class id")
        if (id < 0) {
            throw new Error(`invalid class id ${id}`)
        }
        let eClassData = ePackageData.eClassData[id]
        if (!eClassData) {
            eClassData = this.newClassData(ePackageData)
            ePackageData.eClassData[id] = eClassData
        }
        return eClassData
    }

    private decodePackage(): PackageData {
        const id = this.decodeInt("package id")
        if (id < 0 || id > this._packageData.length) {
            throw new Error(`invalid package id ${id}`)
        }
        if (this._packageData.length == id) {
            // decode package parameters
            const nsURI = this.decodeString()
            const uri = this.decodeURI()

            // retrieve package
            const eResourceSet = this._resource.eResourceSet()
            const packageRegistry = eResourceSet ? eResourceSet.getPackageRegistry() : getPackageRegistry()
            let ePackage = packageRegistry.getPackage(nsURI)
            if (!ePackage && eResourceSet && uri) {
                // a package is encoded with its uri: loaded from it unless the option forbids it
                const eObject = eResourceSet.getEObject(uri, this._loadPackages)
                if (isEPackage(eObject)) {
                    ePackage = eObject
                }
            }
            if (!ePackage) {
                throw new Error(`unable to find package '${nsURI}'`)
            }

            // create new package data
            const ePackageData = this.newPackageData(ePackage)
            ePackageData.eFactory = getRegistryFactory(packageRegistry, ePackage)
            this._packageData.push(ePackageData)
            return ePackageData
        } else {
            return this._packageData[id]
        }
    }

    private decodeFeatureValue(eObject: EObjectInternal, featureData: FeatureData) {
        switch (featureData.featureKind) {
            case BinaryFeatureKind.bfkObjectContainer:
            case BinaryFeatureKind.bfkObjectContainerProxy:
            case BinaryFeatureKind.bfkObject:
            case BinaryFeatureKind.bfkObjectProxy:
            case BinaryFeatureKind.bfkObjectContainment:
            case BinaryFeatureKind.bfkObjectContainmentProxy:
                eObject.eSetFromID(featureData.featureID, this.decodeReferencedObject(featureData))
                break
            case BinaryFeatureKind.bfkObjectList:
            case BinaryFeatureKind.bfkObjectListProxy:
            case BinaryFeatureKind.bfkObjectContainmentList:
            case BinaryFeatureKind.bfkObjectContainmentListProxy: {
                const l = eObject.eGetFromID(featureData.featureID, false, false) as EList<any>
                this.decodeEObjects(l, featureData)
                break
            }
            case BinaryFeatureKind.bfkData: {
                // a nil is a null value (soft.ts audit C03)
                const value = this._decoder.decodeNil()
                    ? null
                    : featureData.eFactory.createFromString(featureData.eDataType, this.decodeString())
                eObject.eSetFromID(featureData.featureID, value)
                break
            }
            case BinaryFeatureKind.bfkDataList: {
                const size = this.decodeSize()
                const values: any[] = []
                for (let i = 0; i < size; i++) {
                    const valueStr = this.decodeString()
                    const value = featureData.eFactory.createFromString(featureData.eDataType, valueStr)
                    values.push(value)
                }
                const l = eObject.eGetResolve(featureData.eFeature, false) as EList<any>
                l.addAll(new ImmutableEList<any>(values))
                break
            }
            case BinaryFeatureKind.bfkEnum: {
                const id = this.decodeInt("enum literal id")
                if (id < 0 || id > this._enumLiterals.length) {
                    throw new Error(`invalid enum literal id ${id}`)
                }
                let valueStr: string
                if (this._enumLiterals.length == id) {
                    valueStr = this.decodeString()
                    this._enumLiterals.push(valueStr)
                } else {
                    valueStr = this._enumLiterals[id]
                }
                const value = featureData.eFactory.createFromString(featureData.eDataType, valueStr)
                eObject.eSetFromID(featureData.featureID, value)
                break
            }

            case BinaryFeatureKind.bfkDate:
                eObject.eSetFromID(featureData.featureID, this.decodeDate())
                break
            case BinaryFeatureKind.bfkNumber:
            case BinaryFeatureKind.bfkFloat32:
                eObject.eSetFromID(featureData.featureID, featureData.isBigInt ? this._decoder.decodeBigInt() : this.decodeNumber())
                break
            case BinaryFeatureKind.bfkByte: {
                // byte features were previously encoded by typescript as data strings, the character of the
                // byte code (the conversion of the factory was then String.fromCharCode, it is now a decimal number)
                let value: number
                if (this._decoder.isStringNext()) {
                    const legacy = this.decodeString()
                    value = legacy.length == 0 ? 0 : legacy.charCodeAt(0)
                } else {
                    value = this.decodeNumber()
                }
                eObject.eSetFromID(featureData.featureID, value)
                break
            }
            case BinaryFeatureKind.bfkBool:
                eObject.eSetFromID(featureData.featureID, this.decodeBoolean())
                break
            case BinaryFeatureKind.bfkString:
                // a nil is a null string (soft.ts audit C03)
                eObject.eSetFromID(featureData.featureID, this._decoder.decodeNil() ? null : this.decodeString())
                break
            case BinaryFeatureKind.bfkByteArray:
                eObject.eSetFromID(featureData.featureID, this.decodeBytes())
                break
        }
    }

    private newClassData(ePackageData: PackageData): ClassData {
        const className = this.decodeString()
        const ePackage = ePackageData.ePackage
        const eClassifier = ePackage.getEClassifier(className)
        if (isEClass(eClassifier)) {
            const classData = new ClassData()
            classData.eClass = eClassifier
            classData.eFactory = ePackageData.eFactory ?? ePackage.getEFactoryInstance()
            classData.featureData = new Array(eClassifier.getFeatureCount())
            return classData
        }
        throw new Error(`Unable to find class ${className} in package  ${ePackage.getNsURI()}`)
    }

    private newPackageData(ePackage: EPackage): PackageData {
        const packageData = new PackageData()
        packageData.ePackage = ePackage
        packageData.eClassData = new Array(ePackage.getEClassifiers().size())
        return packageData
    }

    private newFeatureData(eClassData: ClassData): FeatureData {
        const eFeatureName = this.decodeString()
        const eFeature = eClassData.eClass.getEStructuralFeatureFromName(eFeatureName)
        if (!eFeature) throw new Error(`Unable to find feature ${eFeatureName} in ${eClassData.eClass.getName()} EClass`)
        // a feature the encoder does not write is refused: a derived list, a container set without
        // its containment (soft.go audit G05)
        if (!isSavedFeature(eFeature)) {
            throw new Error(`invalid feature '${eFeatureName}' of '${eClassData.eClass.getName()}' EClass: it is not saved`)
        }
        const featureData = new FeatureData()
        featureData.eFeature = eFeature
        // the id of the feature in this class: the encoder may number its features differently
        featureData.featureID = eClassData.eClass.getFeatureID(eFeature)
        featureData.featureKind = getBinaryCodecFeatureKind(eFeature)
        if (isEReference(eFeature)) {
            const eClass = eFeature.getEReferenceType()
            if (eClass && eClass != getEcorePackage().getEObject()) {
                featureData.eClass = eClass
            }
        }
        if (isEAttribute(eFeature)) {
            featureData.eDataType = eFeature.getEAttributeType()
            // a data type belongs to a package
            featureData.eFactory = featureData.eDataType.getEPackage()!.getEFactoryInstance()
            if (featureData.featureKind == BinaryFeatureKind.bfkNumber) {
                featureData.isBigInt = givesBigInt(featureData.eFactory, featureData.eDataType)
            }
        }
        return featureData
    }

    private decodeURI(): URI | null {
        const id = this.decodeInt("uri id")
        if (id == -1) return null
        else if (id < -1 || id > this._uris.length) {
            throw new Error(`invalid uri id ${id}`)
        } else {
            let uri: URI | null
            if (this._uris.length == id) {
                // build uri: the uri of the resource is encoded as "", none without base uri
                const uriStr = this.decodeString()
                if (uriStr == "") {
                    uri = this._baseURI
                } else {
                    uri = this.resolveURI(new URI(uriStr))
                }
                this._uris.push(uri)
            } else {
                uri = this._uris[id]
            }
            // without uri, the fragment alone: a reference in the resource
            return new URI((uri?.toString() ?? "") + "#" + this.decodeString())
        }
    }

    private resolveURI(uri: URI): URI {
        return this._baseURI ? this._baseURI.resolve(uri) : uri
    }

    private decodeAny(): any {
        return this._decoder.decode()
    }

    private decodeBoolean(): boolean {
        return this._decoder.decodeBoolean()
    }

    // decodeSize decodes the number of elements of a list. The size is read from the input and is
    // not trusted: one that is not a natural number is refused, and so is one larger than the
    // remaining input, since every element takes at least one byte.
    private decodeSize(): number {
        const size = this.decodeNumber()
        if (!Number.isInteger(size) || size < 0) {
            throw new Error(`invalid size ${size}`)
        }
        if (size > this._decoder.remaining()) {
            throw new Error(`invalid size ${size}: only ${this._decoder.remaining()} bytes left`)
        }
        return size
    }

    private decodeNumber(): number {
        return this._decoder.decodeNumber()
    }

    // decodeInt decodes an id: a number that is not an integer, a float or NaN, passed the range
    // tests and was used as an index (soft.ts audit C10)
    private decodeInt(what: string): number {
        const value = this._decoder.decodeNumber()
        if (!Number.isInteger(value)) {
            throw new Error(`invalid ${what} ${value}`)
        }
        return value
    }

    private decodeString(): string {
        return this._decoder.decodeString()
    }

    private decodeBytes(): Uint8Array | null {
        return this._decoder.decodeBinary()
    }

    // decodeDate decodes a date, or null: another value was set in the feature (soft.ts audit C10)
    private decodeDate(): Date | null {
        const value = this._decoder.decode()
        if (value !== null && !(value instanceof Date)) {
            throw new Error(`invalid date ${String(value)}`)
        }
        return value
    }
}

// isOfType returns whether an object of eClass can be set in a reference of eType. A package may be
// loaded twice, by the registry and through another package: a class of the same name and
// namespace is the same type.
function isOfType(eClass: EClass, eType: EClass): boolean {
    if (eType.isSuperTypeOf(eClass) || isSameClass(eClass, eType)) {
        return true
    }
    for (const superType of eClass.getEAllSuperTypes()) {
        if (isSameClass(superType, eType)) {
            return true
        }
    }
    return false
}

// isSameClass returns whether two classes have the same name in packages of the same namespace
function isSameClass(eClass: EClass, other: EClass): boolean {
    if (eClass.getName() != other.getName()) {
        return false
    }
    const ePackage = eClass.getEPackage()
    const otherPackage = other.getEPackage()
    return ePackage != null && otherPackage != null && ePackage.getNsURI() == otherPackage.getNsURI()
}

// isSavedFeature returns whether the encoder may write eFeature: it is not transient, or it is a
// namespace map of the extended meta data, which the encoder writes by default
function isSavedFeature(eFeature: EStructuralFeature): boolean {
    if (isEReference(eFeature)) {
        if (!eFeature.isTransient() && (!eFeature.isContainer() || eFeature.isResolveProxies())) {
            return true
        }
    } else if (!eFeature.isTransient()) {
        return true
    }
    const eAnnotation = eFeature.getEAnnotation(extendedMetaData)
    if (eAnnotation) {
        const name = eAnnotation.getDetails().getValue("name")
        return name == "xmlns:prefix" || name == "xsi:schemaLocation"
    }
    return false
}
