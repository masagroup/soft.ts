// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Err, Ok, Result } from "ts-results-es"
import { BinaryFeatureKind, getBinaryCodecFeatureKind, isDoubleDataType } from "./BinaryFeatureKind.js"
import {
    BinaryOptions,
    EAttribute,
    EClass,
    EcoreUtils,
    EDataType,
    EEncoder,
    EFactory,
    EList,
    EObject,
    EObjectInternal,
    EPackage,
    EReference,
    EResource,
    EStructuralFeature,
    ExtensionCodec,
    isEAttribute,
    isEReference,
    URI
} from "./internal.js"
import { Encoder } from "./msgpack/Encoder.js"

const binaryVersion = 0
const extendedMetaData = "http:///org/eclipse/emf/ecore/util/ExtendedMetaData"
const binarySignature = Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10])

enum CheckType {
    CheckNothing,
    CheckDirectResource,
    CheckResource,
    CheckContainer
}

class PackageData {
    id!: number
    classData: ClassData[] = []
}

class ClassData {
    id: number
    packageID: number
    featureData: FeatureData[] = []

    constructor(id: number, packageID: number) {
        this.id = id
        this.packageID = packageID
    }
}

// filled once built
class FeatureData {
    factory!: EFactory
    dataType!: EDataType
    name!: string
    featureKind!: BinaryFeatureKind | null
    isTransient!: boolean
}

export class BinaryEncoder implements EEncoder {
    private _resource: EResource
    private _baseURI: URI | null | undefined
    private _objectRoot: EObject | null = null
    private _objectToID: Map<EObject, number> = new Map<EObject, number>()
    private _classDataMap: Map<EClass, ClassData> = new Map<EClass, ClassData>()
    private _packageDataMap: Map<EPackage, PackageData> = new Map<EPackage, PackageData>()
    private _uriToIDMap: Map<string, number> = new Map<string, number>()
    private _enumLiteralToIDMap: Map<string, number> = new Map<string, number>()
    private _version: number = binaryVersion
    private _isIDAttributeEncoded: boolean = false
    private _isNamespaceAttributeEncoded: boolean = false
    // set by reinitializeState
    private _encoder!: Encoder
    private _extensionCodec: ExtensionCodec

    constructor(eContext: EResource, options?: Map<string, any>) {
        this._resource = eContext
        this._baseURI = this._resource?.getURI()
        this._isIDAttributeEncoded = options?.get(BinaryOptions.BINARY_OPTION_ID_ATTRIBUTE) ?? false
        this._extensionCodec = options?.get(BinaryOptions.BINARY_OPTION_CODEC_EXTENSION)
        if (options) {
            // like go, namespace attributes are encoded unless the option is explicitly disabled
            this._isNamespaceAttributeEncoded = options.has(BinaryOptions.BINARY_OPTION_NAMESPACE_ATTRIBUTE)
                ? options.get(BinaryOptions.BINARY_OPTION_NAMESPACE_ATTRIBUTE) === true
                : true
        }
    }

    private encodeBoolean(object: boolean) {
        this._encoder.encodeBoolean(object)
    }

    private encodeNumber(object: number) {
        this._encoder.encodeNumber(object)
    }

    private encodeBytes(object: ArrayBufferView) {
        this._encoder.encodeBinary(object)
    }

    private encodeFloat32(object: number) {
        this._encoder.encodeFloat32(object)
    }

    private encodeByte(object: number) {
        this._encoder.encodeUint8(object)
    }

    private encodeString(object: string) {
        this._encoder.encodeString(object)
    }

    private encodeDate(object: Date) {
        this._encoder.encode(object)
    }

    private encodeAny(object: any) {
        this._encoder.encode(object)
    }

    private encodeSignature() {
        this.encodeBytes(binarySignature)
    }

    private encodeVersion() {
        this.encodeNumber(this._version)
    }

    private encodeEObjects(objects: EList<EObject>, check: CheckType) {
        this.encodeNumber(objects.size())
        for (const object of objects) {
            this.encodeEObject(object, check)
        }
    }

    private encodeEObject(eObject: EObject | null, check: CheckType) {
        if (eObject == null) {
            this.encodeNumber(-1)
        } else if (this._objectToID.has(eObject)) {
            this.encodeNumber(this._objectToID.get(eObject)!)
        } else {
            const eObjectInternal = eObject as EObjectInternal

            // object id
            const objectID = this._objectToID.size
            this._objectToID.set(eObject, objectID)
            this.encodeNumber(objectID)

            // object class
            const eClass = eObject.eClass()
            const eClassData = this.encodeClass(eClass)

            let saveFeatureValues = true
            switch (check) {
                case CheckType.CheckDirectResource:
                    if (eObjectInternal.eIsProxy()) {
                        this.encodeNumber(-2)
                        this.encodeURI(eObjectInternal.eProxyURI())
                        saveFeatureValues = false
                    } else {
                        const eResource = eObjectInternal.eInternalResource()
                        if (eResource) {
                            this.encodeNumber(-2)
                            this.encodeURIWithFragment(eResource.getURI(), eResource.getURIFragment(eObjectInternal))
                            saveFeatureValues = false
                        }
                    }
                    break
                case CheckType.CheckResource:
                    if (eObjectInternal.eIsProxy()) {
                        this.encodeNumber(-2)
                        this.encodeURI(eObjectInternal.eProxyURI())
                        saveFeatureValues = false
                    } else {
                        // The resource of the object, or of its container: an object contained in
                        // another resource, such as a data type of Ecore, is encoded as a proxy.
                        const eResource = eObjectInternal.eResource()
                        if (
                            eResource != null &&
                            (eResource != this._resource ||
                                (this._objectRoot != null && !EcoreUtils.isAncestor(this._objectRoot, eObjectInternal)))
                        ) {
                            this.encodeNumber(-2)
                            this.encodeURIWithFragment(eResource.getURI(), eResource.getURIFragment(eObjectInternal))
                            saveFeatureValues = false
                        }
                    }
                    break
                case CheckType.CheckNothing:
                    break
                case CheckType.CheckContainer:
                    break
            }
            if (saveFeatureValues) {
                const objectIDManager = this._resource.getObjectIDManager()
                if (this._isIDAttributeEncoded && objectIDManager) {
                    const id = objectIDManager.getID(eObject)
                    // an object without id has none: 0 and "" are ids (soft.go tests id != nil)
                    if (id !== undefined && id !== null) {
                        this.encodeNumber(-1)
                        this.encodeAny(id)
                    }
                }

                for (let featureID = 0; featureID < eClassData.featureData.length; featureID++) {
                    const featureData = eClassData.featureData[featureID]
                    if (
                        !featureData.isTransient &&
                        (check == CheckType.CheckContainer || featureData.featureKind != BinaryFeatureKind.bfkObjectContainerProxy)
                    ) {
                        this.encodeFeatureValue(eObjectInternal, featureID, featureData)
                    }
                }
            }
            this.encodeNumber(0)
        }
    }

    private encodePackage(ePackage: EPackage): PackageData {
        let ePackageData = this._packageDataMap.get(ePackage)
        if (ePackageData) {
            this.encodeNumber(ePackageData.id)
        } else {
            ePackageData = new PackageData()
            ePackageData.id = this._packageDataMap.size
            this.encodeNumber(ePackageData.id)
            this.encodeString(ePackage.getNsURI())
            this.encodeURI(EcoreUtils.getURI(ePackage))
            this._packageDataMap.set(ePackage, ePackageData)
        }
        return ePackageData
    }

    private encodeClass(eClass: EClass): ClassData {
        let eClassData = this._classDataMap.get(eClass)
        if (eClassData) {
            this.encodeNumber(eClassData.packageID)
            this.encodeNumber(eClassData.id)
        } else {
            eClassData = this.newClassData(eClass)
            this.encodeNumber(eClassData.id)
            this.encodeString(eClass.getName())
            this._classDataMap.set(eClass, eClassData)
        }
        return eClassData
    }

    private encodeURI(uri: URI | null) {
        if (uri == null) {
            this.encodeNumber(-1)
        } else {
            this.encodeURIWithFragment(uri.trimFragment(), uri.fragment)
        }
    }

    private encodeURIWithFragment(uri: URI | null, fragment: string) {
        if (uri == null) {
            this.encodeNumber(-1)
        } else {
            const uriStr = uri.toString()
            if (this._uriToIDMap.has(uriStr)) {
                this.encodeNumber(this._uriToIDMap.get(uriStr)!)
            } else {
                const id = this._uriToIDMap.size
                this._uriToIDMap.set(uriStr, id)
                this.encodeNumber(id)
                this.encodeString(this.relativizeURI(uri).toString())
            }
            this.encodeString(fragment)
        }
    }

    private relativizeURI(uri: URI): URI {
        return this._baseURI ? this._baseURI.relativize(uri) : uri
    }

    private encodeFeatureValue(eObject: EObjectInternal, featureID: number, featureData: FeatureData) {
        if (eObject.eIsSetFromID(featureID)) {
            this.encodeNumber(featureID + 1)
            if (featureData.name.length > 0) {
                this.encodeString(featureData.name)
                featureData.name = ""
            }
            const value = eObject.eGetFromID(featureID, false, false)
            switch (featureData.featureKind) {
                case BinaryFeatureKind.bfkObject:
                case BinaryFeatureKind.bfkObjectContainment: {
                    this.encodeEObject(value as EObject, CheckType.CheckNothing)
                    break
                }
                case BinaryFeatureKind.bfkObjectContainerProxy: {
                    this.encodeEObject(value as EObject, CheckType.CheckResource)
                    break
                }
                case BinaryFeatureKind.bfkObjectContainmentProxy: {
                    this.encodeEObject(value as EObject, CheckType.CheckDirectResource)
                    break
                }
                case BinaryFeatureKind.bfkObjectProxy: {
                    this.encodeEObject(value as EObject, CheckType.CheckResource)
                    break
                }
                case BinaryFeatureKind.bfkObjectList:
                case BinaryFeatureKind.bfkObjectContainmentList: {
                    this.encodeEObjects(value as EList<EObject>, CheckType.CheckNothing)
                    break
                }
                case BinaryFeatureKind.bfkObjectContainmentListProxy: {
                    this.encodeEObjects(value as EList<EObject>, CheckType.CheckDirectResource)
                    break
                }
                case BinaryFeatureKind.bfkObjectListProxy: {
                    this.encodeEObjects(value as EList<EObject>, CheckType.CheckResource)
                    break
                }
                case BinaryFeatureKind.bfkData: {
                    if (value === null || value === undefined) {
                        this._encoder.encodeNil()
                    } else {
                        const valueStr = featureData.factory.convertToString(featureData.dataType, value)
                        this.encodeString(valueStr)
                    }
                    break
                }
                case BinaryFeatureKind.bfkDataList: {
                    const l = value as EList<any>
                    this.encodeNumber(l.size())
                    for (const value of l) {
                        const valueStr = featureData.factory.convertToString(featureData.dataType, value)
                        this.encodeString(valueStr)
                    }
                    break
                }
                case BinaryFeatureKind.bfkEnum: {
                    const literalStr = featureData.factory.convertToString(featureData.dataType, value)
                    if (this._enumLiteralToIDMap.has(literalStr)) {
                        const enumID = this._enumLiteralToIDMap.get(literalStr)!
                        this.encodeNumber(enumID)
                    } else {
                        const enumID = this._enumLiteralToIDMap.size
                        this._enumLiteralToIDMap.set(literalStr, enumID)
                        this.encodeNumber(enumID)
                        this.encodeString(literalStr)
                    }
                    break
                }
                case BinaryFeatureKind.bfkDate: {
                    this.encodeDate(value as Date)
                    break
                }
                case BinaryFeatureKind.bfkNumber: {
                    if (typeof value === "bigint") {
                        this._encoder.encodeBigInt(value)
                    } else if (Object.is(value, -0) && isDoubleDataType(featureData.dataType)) {
                        this._encoder.encodeFloat64(-0)
                    } else {
                        this.encodeNumber(value as number)
                    }
                    break
                }
                case BinaryFeatureKind.bfkFloat32: {
                    this.encodeFloat32(value as number)
                    break
                }
                case BinaryFeatureKind.bfkByte: {
                    this.encodeByte(value as number)
                    break
                }
                case BinaryFeatureKind.bfkBool: {
                    this.encodeBoolean(value as boolean)
                    break
                }
                // a set string, byte array or data value may be null, for an unsettable feature or one
                // with a default: it is written as nil (soft.ts audit C03)
                case BinaryFeatureKind.bfkString: {
                    if (value === null || value === undefined) {
                        this._encoder.encodeNil()
                    } else {
                        this.encodeString(value as string)
                    }
                    break
                }
                case BinaryFeatureKind.bfkByteArray: {
                    if (value === null || value === undefined) {
                        this._encoder.encodeNil()
                    } else {
                        this.encodeBytes(value as Uint8Array)
                    }
                    break
                }
                default: {
                    throw new Error(`feature with feature kind '${featureData.featureKind}' is not supported`)
                }
            }
        }
    }

    private newClassData(eClass: EClass): ClassData {
        const eFeatures = eClass.getEAllStructuralFeatures()
        // the class of an encoded object belongs to a package
        const ePackageData = this.encodePackage(eClass.getEPackage()!)
        // the table grows: a class added to the package after its first encoding gets the next id
        const eClassData = new ClassData(ePackageData.classData.length, ePackageData.id)
        ePackageData.classData.push(eClassData)
        for (const eFeature of eFeatures) {
            eClassData.featureData.push(this.newFeatureData(eFeature))
        }
        return eClassData
    }

    private newFeatureData(eFeature: EStructuralFeature): FeatureData {
        const eFeatureData = new FeatureData()
        eFeatureData.name = eFeature.getName()
        eFeatureData.featureKind = getBinaryCodecFeatureKind(eFeature)
        if (isEReference(eFeature)) {
            const eReference = eFeature as EReference
            eFeatureData.isTransient = eReference.isTransient() || (eReference.isContainer() && !eReference.isResolveProxies())
        } else if (isEAttribute(eFeature)) {
            const eAttribute = eFeature as EAttribute
            const eDataType = eAttribute.getEAttributeType()
            eFeatureData.isTransient = eAttribute.isTransient()
            eFeatureData.dataType = eDataType
            // a data type belongs to a package
            eFeatureData.factory = eDataType.getEPackage()!.getEFactoryInstance()
        }
        // if we have a xmlns prefix map or schema location map, consider it as non transient to ensure
        // information is kept between binary encoder and xml encoder
        if (this._isNamespaceAttributeEncoded) {
            const eAnnotation = eFeature.getEAnnotation(extendedMetaData)
            if (eAnnotation) {
                const name = eAnnotation.getDetails().getValue("name")
                if (name == "xmlns:prefix" || name == "xsi:schemaLocation") {
                    eFeatureData.isTransient = false
                }
            }
        }
        return eFeatureData
    }

    // resetTables forgets the objects, classes, packages, uris and enum literals written before: a
    // resource is decoded from scratch, and a second encode wrote back references to the first one
    // (soft.ts audit C09). encodeObject keeps them: its results are decoded in turn by one decoder.
    private resetTables() {
        this._objectToID.clear()
        this._classDataMap.clear()
        this._packageDataMap.clear()
        this._uriToIDMap.clear()
        this._enumLiteralToIDMap.clear()
    }

    private reinitializeState() {
        this._encoder = new Encoder({ extensionCodec: this._extensionCodec })
        this._objectRoot = null
    }

    encode(eResource: EResource): Result<Uint8Array, Error> {
        if (!eResource) return Err(Error("unable to encode null resource"))

        try {
            this.reinitializeState()
            this.resetTables()
            this.encodeSignature()
            this.encodeVersion()
            this.encodeEObjects(eResource.eContents(), CheckType.CheckContainer)
            return Ok(this._encoder.bytes())
        } catch (err) {
            return Err(err as Error)
        }
    }

    encodeObject(eObject: EObject): Result<Uint8Array, Error> {
        if (!eObject) return Err(Error("unable to encode null object"))

        try {
            this.reinitializeState()
            this._objectRoot = eObject
            this.encodeSignature()
            this.encodeVersion()
            this.encodeEObject(eObject, CheckType.CheckContainer)
            return Ok(this._encoder.bytes())
        } catch (err) {
            return Err(err as Error)
        }
    }

    async encodeAsync(eResource: EResource, stream: WritableStream): Promise<Uint8Array> {
        const r = this.encode(eResource)
        if (r.isOk()) {
            const writer = stream.getWriter()
            try {
                await writer.write(r.value)
            } finally {
                writer.releaseLock()
            }
            return r.value
        } else {
            return Promise.reject(r.error)
        }
    }

    async encodeObjectAsync(eObject: EObject, stream: WritableStream): Promise<Uint8Array> {
        const r = this.encodeObject(eObject)
        if (r.isOk()) {
            const writer = stream.getWriter()
            try {
                await writer.write(r.value)
            } finally {
                writer.releaseLock()
            }
            return r.value
        } else {
            return Promise.reject(r.error)
        }
    }
}
