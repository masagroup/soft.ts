// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { pushAll } from "./utils/Array.js"
import sax from "sax"
import { Err, Ok, Result } from "ts-results-es"
import {
    BufferLike,
    EClass,
    EClassifier,
    EcoreUtils,
    EDataType,
    EDecoder,
    EDiagnostic,
    EDiagnosticImpl,
    EFactory,
    EList,
    EMap,
    EObject,
    EObjectInternal,
    EPackage,
    EPackageRegistry,
    EReference,
    EResource,
    EStructuralFeature,
    IllegalValueDiagnostic,
    ExtendedMetaData,
    getEcorePackage,
    getPackageRegistry,
    isEAttribute,
    isEClass,
    isEDataType,
    isEPackage,
    ReadableStreamLike,
    URI,
    XMLNamespaces,
    XMLOptions
} from "./internal.js"
import { checkSuperTypes } from "./SuperTypesCycle.js"
import { ensureAsyncIterable } from "./utils/Stream.js"
import { ensureUint8Array } from "./utils/TypedArray.js"
import { CODEC_TEXT_OPTION } from "./ECodec.js"
import {
    declaredEncoding,
    declaredEncodingOfBytes,
    decodeUTF8,
    isDeclarationComplete,
    isUTF16,
    isUTF8,
    newXMLTextDecoder,
    sniffUTF16,
    XMLTextDecoder
} from "./XMLEncoding.js"
import { XMLConstants } from "./XMLConstants.js"

type XMLReference = {
    object: EObject
    feature: EStructuralFeature
    id: string
    pos: number
}

const LOAD_OBJECT_TYPE = "object"
const LOAD_ERROR_TYPE = "error"

// adds a decoded value to a many-valued feature without the duplicate scan, which
// made loading a long list quadratic. A list without addUnique falls back to add.
function appendLoaded(eList: EList<EObject>, value: any) {
    if ("addUnique" in eList && typeof eList.addUnique === "function") {
        eList.addUnique(value)
    } else {
        eList.add(value)
    }
}

// inserts a decoded value in a many-valued feature without the duplicate scan, as appendLoaded
function insertLoaded(eList: EList<EObject>, index: number, value: any) {
    if ("insertUnique" in eList && typeof eList.insertUnique === "function") {
        eList.insertUnique(index, value)
    } else {
        eList.insert(index, value)
    }
}

enum LoadFeatureKind {
    Single,
    Many,
    ManyAdd,
    ManyMove,
    Other
}

// UTF8TextDecoder decodes a document in UTF-8, the default
class UTF8TextDecoder implements XMLTextDecoder {
    private _decoder = new TextDecoder("utf-8")

    decode(bytes: Uint8Array, stream: boolean): string {
        return this._decoder.decode(bytes, { stream })
    }
}

export class XMLDecoder implements EDecoder {
    protected _resource: EResource
    // set by each decode method
    protected _parser!: sax.SAXParser
    private _isMalformed: boolean = false
    protected _attributes: { [key: string]: sax.QualifiedAttribute } | null = null
    protected _namespaces: XMLNamespaces = new XMLNamespaces()
    protected _uriToFactories: Map<string, EFactory> = new Map<string, EFactory>()
    protected _prefixesToURI: Map<string, string> = new Map<string, string>()
    protected _elements: string[] = []
    protected _deferred?: EObject[]
    // the root decodeObject decodes, in no resource: the fragment paths of the document are resolved
    // in its tree
    private _isDecodeObject = false
    private _objectRoot: EObject | null = null
    // the objects of the elements, null for an element of a feature value or an error (placeholders)
    protected _objects: (EObject | null)[] = []
    protected _types: any[] = []
    protected _sameDocumentProxies: EObject[] = []
    protected _notFeatures: { uri: string; local: string }[] = [
        { uri: XMLConstants.xsiURI, local: XMLConstants.typeAttrib },
        { uri: XMLConstants.xsiURI, local: XMLConstants.schemaLocationAttrib },
        {
            uri: XMLConstants.xsiURI,
            local: XMLConstants.noNamespaceSchemaLocationAttrib
        },
        // xsi:nil too: EMF's SAXXMLHandler.handleObjectAttribs sets no feature of an xsi attribute
        { uri: XMLConstants.xsiURI, local: XMLConstants.nilAttrib }
    ]
    protected _isResolveDeferred: boolean = false
    protected _isSuppressDocumentRoot: boolean = false
    protected _references: XMLReference[] = []
    protected _packageRegistry: EPackageRegistry
    protected _extendedMetaData: ExtendedMetaData | null = null
    protected _idAttributeName?: string
    // the ids of the objects of the document set by setObjectID (xmi:id)
    protected _ids?: Map<string, EObject>
    protected _text?: string
    // the kind="simple" attribute of a class, if any
    private _simpleFeatures: Map<EClass, EStructuralFeature | null> = new Map<EClass, EStructuralFeature | null>()
    // the version and the encoding of the declaration, read by decode or set
    protected _xmlVersion!: string
    protected _encoding!: string
    // the document type declaration of the document as written, <!DOCTYPE TS>
    protected _documentType = ""
    // the bytes are the UTF-8 of a text (CODEC_TEXT_OPTION): its declared encoding is not read
    private _isText = false
    // the load options of the document: a package it names in xsi:schemaLocation loads with them
    private _options: Map<string, any> | undefined
    // the locations of the xsi:schemaLocation of the document by namespace, the location of
    // xsi:noNamespaceSchemaLocation under ""
    private _urisToLocations: Map<string, URI> = new Map<string, URI>()
    // the xsi:schemaLocation of the root element as written, recorded in the document root: pairs of
    // a namespace and the location of its schema
    private _xsiSchemaLocation = ""
    // the xsi:noNamespaceSchemaLocation of the root element, recorded in the document root under the
    // namespace ""
    private _xsiNoNamespaceSchemaLocation = ""
    // the reasons why the package at the location of a namespace did not load
    private _locationErrors: Map<string, string> = new Map<string, string>()
    // the classes of the document given super types: checked for a cycle of super types at its end
    private _subClasses: EObject[] = []
    // set by each decode method
    private _attachFn!: (eObject: EObject) => void
    private _errorFn!: (eDiagnostic: EDiagnostic) => void

    constructor(resource: EResource, options?: Map<string, any>) {
        this._resource = resource
        const resourceSet = this._resource.eResourceSet()
        this._packageRegistry = resourceSet ? resourceSet.getPackageRegistry() : getPackageRegistry()
        this._options = options
        if (options) {
            this._idAttributeName = options.get(XMLOptions.ID_ATTRIBUTE_NAME)
            this._isSuppressDocumentRoot = options.get(XMLOptions.SUPPRESS_DOCUMENT_ROOT) === true
            this._isResolveDeferred = options.get(XMLOptions.DEFERRED_REFERENCE_RESOLUTION) === true
            this._extendedMetaData = options.get(XMLOptions.EXTENDED_META_DATA)
            this._isText = options.get(CODEC_TEXT_OPTION) === true
            if (options.get(XMLOptions.DEFERRED_ROOT_ATTACHMENT) === true) {
                this._deferred = []
            }
        }
        if (!this._extendedMetaData) {
            this._extendedMetaData = new ExtendedMetaData()
        }
    }

    // setExtendedMetaData sets the ExtendedMetaData of the names and kinds of the features, none (null)
    // reading them under their own names
    setExtendedMetaData(extendedMetaData: ExtendedMetaData | null): void {
        this._extendedMetaData = extendedMetaData
    }

    setXMLVersion(xmlVersion: string): void {
        this._xmlVersion = xmlVersion
    }

    setEncoding(encoding: string): void {
        this._encoding = encoding
    }

    getXMLVersion(): string {
        return this._xmlVersion
    }

    // getEncoding returns the encoding of the document as its declaration names it, "UTF-16" for one in
    // UTF-16 without declaration
    getEncoding(): string {
        return this._encoding
    }

    // getDocumentType returns the document type declaration of the document as it was written,
    // <!DOCTYPE TS>, "" for none
    getDocumentType(): string {
        return this._documentType
    }

    private createSAXParser(): sax.SAXParser {
        // configure parser
        const saxParser = new sax.SAXParser(true, {
            trim: false,
            lowercase: true,
            xmlns: true,
            position: true
        })
        // after the first error of a malformed document, decoding stops (as soft.go): the rest of the
        // document is not read
        this._isMalformed = false
        saxParser.onopentag = (t: sax.QualifiedTag) => this._isMalformed || this.onStartTag(t)
        saxParser.onclosetag = (t: string) => this._isMalformed || this.onEndTag(t)
        saxParser.ontext = (t: string) => this._isMalformed || this.onText(t)
        saxParser.oncdata = (t: string) => this._isMalformed || this.onText(t)
        saxParser.onerror = (e) => this.onError(e)
        saxParser.onprocessinginstruction = (n) => this._isMalformed || this.onProcessingInstruction(n)
        saxParser.ondoctype = (d: string) => this._isMalformed || this.onDocumentType(d)
        return saxParser
    }

    decode(bufferLike: BufferLike): Result<EResource, Error> {
        // contents & errors
        this._attachFn = function (eObject: EObject): void {
            this._resource.eContents().add(eObject)
        }
        this._errorFn = function (eDiagnostic: EDiagnostic): void {
            this._resource.getErrors().add(eDiagnostic)
        }
        // parser & buffer
        const buffer = ensureUint8Array(bufferLike)
        this._parser = this.createSAXParser()
        const text = this.decodeText(buffer)
        if (text !== null) {
            this._parser.write(text).close()
        }

        // check errors
        const errors = this._resource.getErrors()
        return errors.isEmpty() ? Ok(this._resource) : Err(errors.get(0))
    }

    decodeObject(bufferLike: BufferLike): Result<EObject, Error> {
        // object & error
        let error = undefined as Error | undefined
        let object = undefined as EObject | undefined
        this._isDecodeObject = true
        this._attachFn = function (eObject: EObject): void {
            if (!object) {
                object = eObject
            }
        }
        this._errorFn = function (eDiagnostic: EDiagnostic): void {
            if (!error) {
                error = eDiagnostic
            }
        }
        // parser & buffer
        const buffer = ensureUint8Array(bufferLike)
        this._parser = this.createSAXParser()
        const text = this.decodeText(buffer)
        if (text !== null) {
            this._parser.write(text).close()
        }
        // check error
        // no object for a document without element: Ok(undefined), as before
        return error ? Err(error) : Ok(object!)
    }

    async decodeAsync(streamLike: ReadableStreamLike<BufferLike>): Promise<EResource> {
        // content & error
        const errors = this._resource.getErrors()
        const contents = this._resource.eContents()
        this._attachFn = function (eObject: EObject): void {
            contents.add(eObject)
        }
        this._errorFn = function (eDiagnostic: EDiagnostic): void {
            errors.add(eDiagnostic)
        }
        // parser & buffer
        this._parser = this.createSAXParser()
        await this.writeStream(streamLike)
        // close parser
        this._parser.close()
        // result
        return errors.isEmpty() ? this._resource : Promise.reject(errors.get(0))
    }

    async decodeObjectAsync(streamLike: ReadableStreamLike<BufferLike>): Promise<EObject> {
        // object & error
        let error = undefined as Error | undefined
        let object = undefined as EObject | undefined
        this._isDecodeObject = true
        this._attachFn = function (eObject: EObject): void {
            if (!object) {
                object = eObject
            }
        }
        this._errorFn = function (eDiagnostic: EDiagnostic): void {
            if (!error) {
                error = eDiagnostic
            }
        }
        // parser & buffer
        this._parser = this.createSAXParser()
        await this.writeStream(streamLike)
        // close parser
        this._parser.close()
        // result
        // no object for a document without element: undefined, as before
        return error ? Promise.reject(error) : object!
    }

    private async writeStream(streamLike: ReadableStreamLike<BufferLike>): Promise<void> {
        // a single streaming decoder keeps multibyte characters split across chunks intact; it is
        // chosen once the first bytes hold the XML declaration, if any
        let textDecoder = null as XMLTextDecoder | null
        let head = new Uint8Array(0)
        const write = (bytes: Uint8Array, stream: boolean): boolean => {
            if (!textDecoder) {
                textDecoder = this.selectTextDecoder(bytes)
                if (!textDecoder) {
                    return false
                }
            }
            const text = textDecoder.decode(bytes, stream)
            if (text.length > 0) {
                this._parser.write(text)
            }
            return true
        }
        for await (const bufferLike of ensureAsyncIterable(streamLike)) {
            let bytes = ensureUint8Array(bufferLike)
            if (!textDecoder) {
                const joined = new Uint8Array(head.length + bytes.length)
                joined.set(head)
                joined.set(bytes, head.length)
                if (!isDeclarationComplete(joined)) {
                    head = joined
                    continue
                }
                bytes = joined
            }
            if (!write(bytes, true)) {
                return
            }
        }
        write(textDecoder ? new Uint8Array(0) : head, false)
    }

    // decodeText returns the text of the bytes of a document, in the encoding it declares, null for an
    // encoding it cannot read, reported as an error
    private decodeText(bytes: Uint8Array): string | null {
        if (this._isText) {
            return decodeUTF8(bytes)
        }
        const textDecoder = this.selectTextDecoder(bytes)
        if (!textDecoder) {
            return null
        }
        return textDecoder instanceof UTF8TextDecoder ? decodeUTF8(bytes) : textDecoder.decode(bytes, false)
    }

    // selectTextDecoder returns the decoder of a document by its first bytes, as XML 1.0 appendix F:
    // UTF-16 by a byte order mark or a declaration without one, else the encoding its declaration
    // names, UTF-8 by default. A document in UTF-16 must declare UTF-16, and an encoding nor IANA nor
    // WHATWG knows is an error: null is returned.
    private selectTextDecoder(head: Uint8Array): XMLTextDecoder | null {
        if (this._isText) {
            return new UTF8TextDecoder()
        }
        const utf16 = sniffUTF16(head)
        if (utf16) {
            this._encoding = "UTF-16"
            const label = declaredEncoding(
                new TextDecoder(head[0] == 0 || head[0] == 0xfe ? "utf-16be" : "utf-16le").decode(head.subarray(0, 2048))
            )
            if (label != "" && !isUTF16(label)) {
                this.decodeError(`encoding "${label}" of a document in UTF-16`)
                return null
            }
            return utf16
        }
        const label = declaredEncodingOfBytes(head)
        if (label == "" || isUTF8(label)) {
            return new UTF8TextDecoder()
        }
        const textDecoder = newXMLTextDecoder(label)
        if (!textDecoder) {
            this.decodeError(`unsupported encoding "${label}"`)
        }
        return textDecoder
    }

    // onDocumentType keeps the document type declaration of the document, read before its root
    private onDocumentType(doctype: string) {
        if (this._objects.length == 0 && this._documentType == "") {
            this._documentType = "<!DOCTYPE" + doctype + ">"
        }
    }

    private onProcessingInstruction(node: { name: string; body: string }) {
        if (node.name == "xml") {
            const ver = this.procInst("version", node.body)
            if (ver != "") {
                this._xmlVersion = ver
            }

            const encoding = this.procInst("encoding", node.body)
            if (encoding != "") {
                this._encoding = encoding
            }
        }
    }

    private procInst(param: string, s: string): string {
        // the value is between double or single quotes
        const regexp = new RegExp(param + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')")
        const match = regexp.exec(s)
        return match ? (match[1] ?? match[2]) : ""
    }

    private onStartTag(tag: sax.QualifiedTag) {
        this._elements.push(tag.local)
        this.setAttributes(tag.attributes)
        this._namespaces.pushContext()
        this.handlePrefixMapping()
        if (this._objects.length == 0) {
            this.handleSchemaLocation()
        }
        this.processElement(tag.uri, tag.local)
    }

    private onEndTag(tagName: string) {
        this._elements.pop()

        let eRoot: EObject | null = null
        let eObject: EObject | null = null
        if (this._objects.length > 0) {
            eRoot = this._objects[0]
            // the array is not empty
            eObject = this._objects.pop() as EObject | null
        }

        const eType = this._types.pop()
        if (this._text !== undefined) {
            if (eType === LOAD_OBJECT_TYPE) {
                if (this._text.length > 0) {
                    // the text of an element is the simple content of its class if it has one, else a proxy URI
                    // LOAD_OBJECT_TYPE: the element has an object
                    const eLoadedObject = eObject!
                    const eSimpleFeature = this.getSimpleFeature(eLoadedObject.eClass())
                    if (eSimpleFeature) {
                        this.setFeatureValue(eLoadedObject, eSimpleFeature, this._text, -1)
                    } else {
                        this.handleProxy(eLoadedObject, this._text)
                    }
                }
            } else if (eType !== LOAD_ERROR_TYPE) {
                if (eObject == null && this._objects.length > 0) {
                    eObject = this._objects[this._objects.length - 1]
                }
                // a feature element is handled for an element that has an object
                this.setFeatureValue(eObject!, eType as EStructuralFeature, this._text, -1)
            }
        }
        delete this._text

        if (this._elements.length == 0) {
            if (this._deferred) {
                // attached as the roots that are not deferred: decodeObject returns its root, not
                // added to the resource (soft.go audit F11)
                this._deferred.forEach((element) => {
                    this._attachFn(element)
                })
            }
            this.handleReferences()
            const err = checkSuperTypes(this._subClasses)
            if (err) {
                this.decodeError(err.message)
            }
            this._subClasses = []
            this.recordSchemaLocations(eRoot)
        }

        const context = this._namespaces.popContext()
        context.forEach((element) => {
            this._uriToFactories.delete(element.uri)
        })
    }

    private onText(text: string): void {
        if (this._text !== undefined) {
            this._text += text
        }
    }

    private onError(err: Error) {
        if (!this._isMalformed) {
            this._isMalformed = true
            this.decodeError(err.message)
        }
        // sax keeps its error and throws it on the next write or close unless it is resumed
        this._parser.resume()
    }

    private setAttributes(attributes: { [key: string]: sax.QualifiedAttribute } | null): {
        [key: string]: sax.QualifiedAttribute
    } | null {
        const oldAttributes = this._attributes
        this._attributes = attributes
        return oldAttributes
    }

    protected getAttributeValue(uri: string, local: string): string | null {
        if (this._attributes) {
            for (const i in this._attributes) {
                const attr = this._attributes[i]
                if (attr.uri == uri && attr.local == local) {
                    return attr.value
                }
            }
        }
        return null
    }

    private handlePrefixMapping(): void {
        if (this._attributes) {
            for (const i in this._attributes) {
                const attr = this._attributes[i]
                if (attr.prefix == XMLConstants.xmlNS) {
                    this.startPrefixMapping(attr.local, attr.value)
                }
            }
        }
    }

    private startPrefixMapping(prefix: string, uri: string) {
        this._namespaces.declarePrefix(prefix, uri)
        if (this._prefixesToURI.has(prefix)) {
            let index = 1
            while (this._prefixesToURI.has(prefix + "_" + index)) {
                index++
            }
            prefix += "_" + index
        }
        this._prefixesToURI.set(prefix, uri)
        this._uriToFactories.delete(uri)
    }

    private recordSchemaLocations(eObject: EObject | null) {
        if (this._extendedMetaData && eObject) {
            const xmlnsPrefixMapFeature = this._extendedMetaData.getXMLNSPrefixMapFeature(eObject.eClass())
            if (xmlnsPrefixMapFeature) {
                const m = eObject.eGet(xmlnsPrefixMapFeature) as EMap<string, string>
                for (const [key, value] of this._prefixesToURI) {
                    m.put(key, value)
                }
            }
            // the schema of each namespace, as the document wrote it, which a save writes back, as
            // EMF does: the schema without namespace under "". A document that names none leaves the
            // map unbuilt.
            const xsiSchemaLocationFeature = this._extendedMetaData.getXSISchemaLocationMapFeature(eObject.eClass())
            if (xsiSchemaLocationFeature && (this._xsiSchemaLocation != "" || this._xsiNoNamespaceSchemaLocation != "")) {
                const m = eObject.eGet(xsiSchemaLocationFeature) as EMap<string, string>
                const pairs = this._xsiSchemaLocation.split(/\s+/).filter((pair) => pair.length > 0)
                for (let i = 0; i + 1 < pairs.length; i += 2) {
                    m.put(pairs[i], pairs[i + 1])
                }
                if (this._xsiNoNamespaceSchemaLocation != "") {
                    m.put("", this._xsiNoNamespaceSchemaLocation)
                }
            }
        }
    }

    private handleSchemaLocation(): void {
        const xsiSchemaLocation = this.getAttributeValue(XMLConstants.xsiURI, XMLConstants.schemaLocationAttrib)
        if (xsiSchemaLocation) {
            this.handleXSISchemaLocation(xsiSchemaLocation)
        }

        const xsiNoNamespaceSchemaLocation = this.getAttributeValue(XMLConstants.xsiURI, XMLConstants.noNamespaceSchemaLocationAttrib)
        if (xsiNoNamespaceSchemaLocation) {
            this.handleXSINoNamespaceSchemaLocation(xsiNoNamespaceSchemaLocation)
        }
    }

    // handleXSISchemaLocation records the locations of xsi:schemaLocation, pairs of a namespace and a
    // location, a relative location resolved against the uri of the resource. The package of a
    // namespace loads from its location when the package registry does not know it (see
    // getPackageFromLocation).
    protected handleXSISchemaLocation(loc: string): void {
        this._xsiSchemaLocation = loc
        const fields = loc.split(/\s+/).filter((field) => field.length > 0)
        for (let i = 0; i + 1 < fields.length; i += 2) {
            this.putLocation(fields[i], fields[i + 1])
        }
    }

    // handleXSINoNamespaceSchemaLocation records the location of the elements without namespace.
    protected handleXSINoNamespaceSchemaLocation(loc: string): void {
        this._xsiNoNamespaceSchemaLocation = loc.trim()
        this.putLocation("", loc.trim())
    }

    private putLocation(uri: string, location: string) {
        let locationURI: URI
        try {
            locationURI = new URI(location)
        } catch {
            return
        }
        const resourceURI = this._resource.getURI()
        if (resourceURI && !locationURI.isAbsolute()) {
            locationURI = resourceURI.resolve(locationURI)
        }
        this._urisToLocations.set(uri, locationURI)
    }

    // getPackageFromLocation loads the package of the namespace uri from its schema location, through
    // the resource set with the options of the document, and registers it in the package registry of
    // the resource set (EMF XMLHandler.getPackageForURI). A resource of the resource set at the location
    // is reused, loaded when it is not: a resource being loaded, as in a cycle of schema locations,
    // gives the package already decoded. It returns null without a location or a resource set, or when
    // the location has no package, the reason recorded for the diagnostic of the unknown package.
    private getPackageFromLocation(uri: string): EPackage | null {
        const location = this._urisToLocations.get(uri)
        const eResourceSet = this._resource.eResourceSet()
        if (!location || !eResourceSet) {
            return null
        }
        let eResource = eResourceSet.getResource(location, false)
        if (!eResource) {
            eResource = eResourceSet.createResource(location)
            if (!eResource) {
                this._locationErrors.set(uri, location.toString() + ": no codec")
                return null
            }
            this.loadLocation(eResource)
            if (!eResource.isLoaded() || !eResource.getErrors().isEmpty()) {
                // a location that does not load is not kept in the resource set
                eResourceSet.getResources().remove(eResource)
                const reason = eResource.getErrors().isEmpty() ? "not loaded" : eResource.getErrors().get(0).message
                this._locationErrors.set(uri, location.toString() + ": " + reason)
                return null
            }
        } else if (!eResource.isLoaded() && !eResource.isLoading()) {
            this.loadLocation(eResource)
        }
        for (const eObject of eResource.eContents()) {
            if (isEPackage(eObject)) {
                eResourceSet.getPackageRegistry().registerPackage(eObject)
                return eObject
            }
        }
        this._locationErrors.set(uri, location.toString() + ": no package")
        return null
    }

    private loadLocation(eResource: EResource) {
        try {
            eResource.loadSync(this._options)
        } catch (e) {
            // a resource of a location has the location as uri
            eResource.getErrors().add(new EDiagnosticImpl(e instanceof Error ? e.message : String(e), eResource.getURI()!.toString(), 0, 0))
        }
    }

    protected getXSIType(): string | null {
        return this.getAttributeValue(XMLConstants.xsiURI, XMLConstants.typeAttrib)
    }

    // isTopObjectsElement reports whether the top element {uri}local holds the roots of the document
    // (xmi:XMI, as EMF's XMIHandler reads it): its children are read as the roots, and the element is
    // no error. None in an XML document.
    protected isTopObjectsElement(uri: string, local: string): boolean {
        return false
    }

    private processElement(uri: string, local: string) {
        if (this._objects.length == 0) {
            if (this._elements.length == 1 && this.isTopObjectsElement(uri, local)) {
                return
            }
            const eObject = this.createTopObject(uri, local)
            if (eObject) {
                if (this._isDecodeObject && !this._objectRoot) {
                    this._objectRoot = eObject
                }
                if (this._deferred) {
                    this._deferred.push(eObject)
                } else {
                    this._attachFn(eObject)
                }
            }
        } else {
            this.handleFeature(uri, local)
        }
    }

    private validateObject(eObject: EObject | null, uri: string, typeName: string) {
        if (!eObject) {
            this.decodeError("Class {'" + uri + "':'" + typeName + "'} not found")
        }
    }

    private processObject(eObject: EObject | null) {
        if (eObject) {
            this._objects.push(eObject)
            this._types.push(LOAD_OBJECT_TYPE)
            // capture the text of the element of a class with simple content
            if (this.getSimpleFeature(eObject.eClass())) {
                this._text = ""
            }
        } else {
            // a placeholder, so onEndTag pops it and not the object holding the element
            this._types.push(LOAD_ERROR_TYPE)
            this._objects.push(null)
        }
    }

    private getSimpleFeature(eClass: EClass): EStructuralFeature | null {
        let eFeature = this._simpleFeatures.get(eClass)
        if (eFeature === undefined) {
            eFeature = null
            if (this._extendedMetaData) {
                for (const f of eClass.getEAllStructuralFeatures()) {
                    if (isEAttribute(f) && this._extendedMetaData.getFeatureKind(f) === "simple") {
                        eFeature = f
                        break
                    }
                }
            }
            this._simpleFeatures.set(eClass, eFeature)
        }
        return eFeature
    }

    private createTopObject(uri: string, local: string): EObject | null {
        const eFactory = this.getFactoryForURI(uri)
        if (eFactory) {
            const ePackage = eFactory.getEPackage()
            const eClass = this._extendedMetaData ? this._extendedMetaData.getDocumentRoot(ePackage) : null
            if (eClass) {
                // add document root to object list & handle its features
                let eObject = this.createObjectWithFactory(eFactory, eClass, false)
                this.processObject(eObject)
                this.handleFeature(uri, local)
                // the document root is suppressed when its feature holds the root object: a root
                // element of simple type is a data value of the document root, which stays
                if (this._isSuppressDocumentRoot && this._types.length > 1 && this._types[1] == LOAD_OBJECT_TYPE && this._objects[1]) {
                    // remove document root from object list
                    this._objects.splice(0, 1)
                    // remove type info from type list
                    this._types.splice(0, 1)
                    if (this._objects.length > 0) {
                        eObject = this._objects[0]
                        // remove new object from its container ( document root ): nothing for a placeholder
                        if (eObject) {
                            EcoreUtils.remove(eObject)
                        }
                    }
                }
                return eObject
            } else {
                const eType = this.getType(ePackage, local)
                const eObject = this.createObjectWithFactory(eFactory, eType)
                this.validateObject(eObject, uri, local)
                this.processObject(eObject)
                return eObject
            }
        } else {
            const prefix = this._namespaces.getPrefix(uri)
            if (prefix) this.handleUnknownPackage(prefix, uri)
            else this.handleUnknownURI(uri)
            // a placeholder, as for an unknown class: the children of the element are its content, not
            // roots, as EMF's XMLHandler skips the content of an element in error
            this.processObject(null)
            return null
        }
    }

    private createObjectWithFactory(
        eFactory: EFactory | null | undefined,
        eType: EClassifier | null | undefined,
        handleAttributes: boolean = true
    ): EObject | null {
        if (eFactory) {
            if (isEClass(eType) && !eType.isAbstract()) {
                const eObject = eFactory.create(eType)
                if (eObject && handleAttributes) {
                    this.handleAttributes(eObject)
                }
                return eObject
            }
        }
        return null
    }

    private createObjectFromFeatureType(eObject: EObject, eFeature: EStructuralFeature): EObject | null {
        let eResult: EObject | null = null
        if (eFeature?.getEType()) {
            const eType = eFeature.getEType()!
            // a classifier belongs to a package
            const ePackage = eType.getEPackage()!
            // the factory the package registry chose for the package, else its factory instance
            let eFactory = this.getFactoryForURI(ePackage.getNsURI())
            if (!eFactory || eFactory.getEPackage() != ePackage) {
                eFactory = ePackage.getEFactoryInstance()
            }
            eResult = this.createObjectWithFactory(eFactory, eType)
            // a type the factory cannot create (an abstract class) is reported, as EMF's
            // createObjectFromFeatureType calls validateCreateObjectFromFactory (soft.go audit F09)
            if (!eResult) {
                const typeName = this._extendedMetaData ? this._extendedMetaData.getName(eType) : eType.getName()
                this.validateObject(eResult, ePackage.getNsURI(), typeName)
            }
        }
        if (eResult) {
            this.setFeatureValue(eObject, eFeature, eResult, -1)
        }
        this.processObject(eResult)
        return eResult
    }

    private createObjectFromTypeName(eObject: EObject, qname: string, eFeature: EStructuralFeature): EObject | null {
        let prefix = ""
        let local = qname
        const index = qname.indexOf(":")
        if (index != -1) {
            prefix = qname.slice(0, index)
            local = qname.slice(index + 1)
        }

        // an undeclared prefix is the namespace "", as in soft.go
        const uri = this._namespaces.getURI(prefix) ?? ""
        const eFactory = this.getFactoryForURI(uri)
        if (!eFactory) {
            this.handleUnknownPackage(prefix, uri)
            // as EMF's XMLHandler.createObjectFromTypeName, which always ends with processObject: the
            // callers pop an entry, and a placeholder keeps the stack in step with the elements
            this.processObject(null)
            return null
        }

        const eType = this.getType(eFactory.getEPackage(), local)
        const eResult = this.createObjectWithFactory(eFactory, eType)
        this.validateObject(eResult, uri, local)
        if (eResult) {
            this.setFeatureValue(eObject, eFeature, eResult, -1)
        }
        this.processObject(eResult)
        return eResult
    }

    private getFactoryForURI(uri: string): EFactory | null | undefined {
        let factory: EFactory | null | undefined = this._uriToFactories.get(uri)
        if (factory == undefined) {
            factory = this._packageRegistry.getFactory(uri)
            if (!factory && this.getPackageFromLocation(uri)) {
                factory = this._packageRegistry.getFactory(uri)
            }
            if (factory) {
                this._uriToFactories.set(uri, factory)
            }
        }
        return factory
    }

    // isNull returns whether the element has xsi:nil set to a true xsd:boolean ("true" or "1"), as
    // EMF's XMLHandler.isNull.
    private isNull(): boolean {
        const value = this.getAttributeValue(XMLConstants.xsiURI, XMLConstants.nilAttrib)?.trim()
        return value == "true" || value == "1"
    }

    private handleFeature(uri: string, local: string) {
        let eObject: EObject | null = null
        if (this._objects.length > 0) {
            eObject = this._objects[this._objects.length - 1]
        }

        if (eObject) {
            const eFeature = this.getFeature(eObject, local)
            if (eFeature) {
                const featureKind = this.getLoadFeatureKind(eFeature)
                const isNil = this.isNull()
                if (isNil && (featureKind == LoadFeatureKind.Single || featureKind == LoadFeatureKind.Many)) {
                    // a data type value set to nil: null, not the text of the element ("")
                    this.setFeatureValue(eObject, eFeature, null, -1)
                    this._types.push(LOAD_ERROR_TYPE)
                    this._objects.push(null)
                } else if (featureKind == LoadFeatureKind.Single || featureKind == LoadFeatureKind.Many) {
                    this._text = ""
                    this._types.push(eFeature)
                    this._objects.push(null)
                } else if (isNil) {
                    // an unsettable object feature set to nil, as the encoder writes it: no object is
                    // created, and a placeholder keeps the stack of objects in step with the elements
                    if (!eFeature.isMany()) {
                        eObject.eSet(eFeature, null)
                    }
                    this._types.push(LOAD_ERROR_TYPE)
                    this._objects.push(null)
                } else {
                    const xsiType = this.getXSIType()
                    if (xsiType) {
                        this.createObjectFromTypeName(eObject, xsiType, eFeature)
                    } else {
                        this.createObjectFromFeatureType(eObject, eFeature)
                    }
                }
            } else {
                // a placeholder, so onEndTag pops it and not a real ancestor
                this._types.push(LOAD_ERROR_TYPE)
                this._objects.push(null)
                this.handleUnknownFeature(local)
            }
        } else {
            this._types.push(LOAD_ERROR_TYPE)
            this._objects.push(null)
            this.handleUnknownFeature(local)
        }
    }

    private handleReferences() {
        for (const eProxy of this._sameDocumentProxies) {
            for (const eReference of eProxy.eClass().getEAllReferences()) {
                const eOpposite = eReference.getEOpposite()
                if (eOpposite && eOpposite.isChangeable() && eProxy.eIsSet(eReference)) {
                    // a same document proxy has a proxy uri
                    const resolvedObject = this.getEObject((eProxy as EObjectInternal).eProxyURI()!.fragment)
                    if (resolvedObject) {
                        let proxyHolder: EObject
                        if (eReference.isMany()) {
                            const value = eProxy.eGet(eReference)
                            const list = value as EList<EObject>
                            proxyHolder = list.get(0)
                        } else {
                            const value = eProxy.eGet(eReference)
                            proxyHolder = value as EObject
                        }

                        if (eOpposite.isMany()) {
                            const value = proxyHolder.eGetResolve(eOpposite, false)
                            const holderContents = value as EList<EObject>
                            const resolvedIndex = holderContents.indexOf(resolvedObject)
                            if (resolvedIndex != -1) {
                                const proxyIndex = holderContents.indexOf(eProxy)
                                holderContents.moveTo(resolvedIndex, proxyIndex)
                                if (proxyIndex > resolvedIndex) {
                                    holderContents.removeAt(proxyIndex - 1)
                                } else {
                                    holderContents.removeAt(proxyIndex + 1)
                                }
                                break
                            }
                        }

                        let replace = false
                        if (eReference.isMany()) {
                            const value = resolvedObject.eGet(eReference)
                            const list = value as EList<EObject>
                            replace = !list.contains(proxyHolder)
                        } else {
                            const value = resolvedObject.eGet(eReference)
                            const object = value as EObject
                            replace = object != proxyHolder
                        }

                        if (replace) {
                            if (eOpposite.isMany()) {
                                const value = proxyHolder.eGetResolve(eOpposite, false)
                                const list = value as EList<EObject>
                                const ndx = list.indexOf(eProxy)
                                list.set(ndx, resolvedObject)
                            } else {
                                proxyHolder.eSet(eOpposite, resolvedObject)
                            }
                        }
                        break
                    }
                }
            }
        }

        for (const reference of this._references) {
            const eObject = this.getEObject(reference.id)
            if (eObject) {
                this.setFeatureValue(reference.object, reference.feature, eObject, reference.pos)
            } else {
                this.decodeError("Unresolved reference '" + reference.id + "'")
            }
        }
    }

    protected handleAttributes(eObject: EObject) {
        if (this._attributes) {
            for (const i in this._attributes) {
                const attr = this._attributes[i]
                if (attr.local == this._idAttributeName) {
                    const idManager = this._resource.getObjectIDManager()
                    if (idManager) {
                        try {
                            idManager.setID(eObject, attr.value)
                        } catch (e) {
                            this.decodeError(e instanceof Error ? e.message : String(e))
                        }
                    }
                } else if (attr.local == XMLConstants.href) {
                    this.handleProxy(eObject, attr.value)
                } else if (attr.prefix != XMLConstants.xmlNS && this.isUserAttribute(attr)) {
                    this.setAttributeValue(eObject, attr)
                }
            }
        }
    }

    private isUserAttribute(attr: sax.QualifiedAttribute): boolean {
        for (const i in this._notFeatures) {
            const feature = this._notFeatures[i]
            if (feature.uri == attr.uri && feature.local == attr.local) {
                return false
            }
        }
        return true
    }

    private handleProxy(eProxy: EObject, id: string): void {
        let uri: URI
        try {
            uri = new URI(id)
        } catch {
            return
        }

        // in a resource without uri, the uri is kept as it is written, as EMF's XMLHandler resolves no
        // uri when the resource has none
        const eObjectInternal = eProxy as EObjectInternal
        const resourceURI = this._resource.getURI()
        if (!resourceURI) {
            eObjectInternal.eSetProxyURI(uri)
            return
        }

        // resolve reference uri
        if (!uri.isAbsolute()) {
            uri = resourceURI.resolve(uri)
        }

        // set object proxy uri
        eObjectInternal.eSetProxyURI(uri)

        if (resourceURI.equals(uri.trimFragment())) {
            this._sameDocumentProxies.push(eProxy)
        }
    }

    private setAttributeValue(eObject: EObject, attr: sax.QualifiedAttribute) {
        const eFeature = this.getFeature(eObject, attr.local)
        if (eFeature) {
            const kind = this.getLoadFeatureKind(eFeature)
            if (kind == LoadFeatureKind.Single || kind == LoadFeatureKind.Many) {
                this.setFeatureValue(eObject, eFeature, attr.value, -2)
            } else {
                this.setValueFromId(eObject, eFeature as EReference, attr.value)
            }
        } else {
            this.handleUnknownFeature(attr.local)
        }
    }

    private setFeatureValue(eObject: EObject, eFeature: EStructuralFeature, value: any, position: number) {
        const kind = this.getLoadFeatureKind(eFeature)
        switch (kind) {
            case LoadFeatureKind.Single: {
                const eDataType = eFeature.getEType() as EDataType
                if (value === null || value === undefined) {
                    eObject.eSet(eFeature, null)
                } else {
                    const eFactory = this.factoryFor(eFeature, eDataType)
                    if (eFactory) {
                        const literal = this.createFromString(eFeature, eFactory, eDataType, value as string)
                        if (literal.ok) eObject.eSet(eFeature, literal.value)
                    }
                }
                break
            }
            case LoadFeatureKind.Many: {
                const eDataType = eFeature.getEType() as EDataType
                const eList = eObject.eGetResolve(eFeature, false) as EList<EObject>
                if (position == -2) {
                    // a list written as one XML attribute holds its values separated by white
                    // space, which EMF's XMLHelperImpl splits the same way
                    if (typeof value === "string") {
                        const eFactory = this.factoryFor(eFeature, eDataType)
                        if (eFactory) {
                            for (const token of value.split(/\s+/)) {
                                if (token.length > 0) {
                                    const literal = this.createFromString(eFeature, eFactory, eDataType, token)
                                    if (literal.ok) appendLoaded(eList, literal.value)
                                }
                            }
                        }
                    }
                } else {
                    if (value === null || value === undefined) {
                        appendLoaded(eList, null)
                    } else {
                        const eFactory = this.factoryFor(eFeature, eDataType)
                        if (eFactory) {
                            const literal = this.createFromString(eFeature, eFactory, eDataType, value as string)
                            if (literal.ok) appendLoaded(eList, literal.value)
                        }
                    }
                }
                break
            }
            case LoadFeatureKind.ManyAdd:
            case LoadFeatureKind.ManyMove: {
                if (value && eFeature == getEcorePackage().getEClass_ESuperTypes()) {
                    this._subClasses.push(eObject)
                }
                const eList = eObject.eGetResolve(eFeature, false) as EList<EObject>
                if (position == -1) {
                    appendLoaded(eList, value)
                } else if (position == -2) {
                    eList.clear()
                } else if (eObject == value) {
                    const index = eList.indexOf(value)
                    if (index == -1) {
                        eList.insert(position, value)
                    } else {
                        eList.moveTo(index, position)
                    }
                } else if (kind == LoadFeatureKind.ManyAdd) {
                    // a forward reference, resolved after the references before it in its list: it
                    // takes its position in the list, as EMF's XMLHelperImpl.setValue inserts it
                    insertLoaded(eList, Math.min(position, eList.size()), value)
                } else {
                    // as EMF's XMLHelperImpl.setManyReference: the value is moved to its position when the
                    // other side of the reference has put it in the list, and inserted there otherwise (a
                    // document naming one side only, or every reference resolved at the end with
                    // DEFERRED_REFERENCE_RESOLUTION). A position out of the list is reported, as EMF
                    // reports the exception of the list.
                    const index = eList.indexOf(value)
                    const size = eList.size()
                    if (index == -1 && position <= size) {
                        eList.insert(position, value)
                    } else if (index != -1 && position < size) {
                        eList.moveTo(index, position)
                    } else {
                        this.decodeError(
                            `Invalid position ${position} of a reference of feature '${eFeature.getName()}': the list has ${size} elements`
                        )
                    }
                }
                break
            }
            default: {
                eObject.eSet(eFeature, value)
            }
        }
    }

    private setValueFromId(eObject: EObject, eReference: EReference, ids: string) {
        let mustAdd = this._isResolveDeferred
        let mustAddOrNotOppositeIsMany = false
        let isFirstID = true
        let position = 0
        let qName = ""
        // split on any white space, as a parser normalizes it: an empty list has no token
        const tokens = ids.split(/\s+/).filter((token) => token.length > 0)
        const references: XMLReference[] = []
        for (let id of tokens) {
            const index = id.indexOf("#")
            if (index != -1) {
                if (index == 0) {
                    id = id.slice(1)
                } else {
                    const oldAttributes = this.setAttributes(null)
                    let eProxy: EObject | null
                    if (qName.length == 0) {
                        eProxy = this.createObjectFromFeatureType(eObject, eReference)
                    } else {
                        eProxy = this.createObjectFromTypeName(eObject, qName, eReference)
                    }
                    this.setAttributes(oldAttributes)
                    if (eProxy) {
                        this.handleProxy(eProxy, id)
                    }
                    // pop what the creation of the proxy pushed, as EMF's XMLHandler.setValueFromId
                    this._objects.pop()
                    this._types.pop()
                    qName = ""
                    position++
                    continue
                }
            } else {
                const index = id.indexOf(":")
                if (index != -1) {
                    qName = id
                    continue
                }
            }

            if (!this._isResolveDeferred) {
                if (isFirstID) {
                    const eOpposite = eReference.getEOpposite()
                    if (eOpposite) {
                        mustAdd = eOpposite.isTransient() || eReference.isMany()
                        mustAddOrNotOppositeIsMany = mustAdd || !eOpposite.isMany()
                    } else {
                        mustAdd = true
                        mustAddOrNotOppositeIsMany = true
                    }
                    isFirstID = false
                }

                if (mustAddOrNotOppositeIsMany) {
                    const resolved = this.getEObject(id)
                    if (resolved) {
                        this.setFeatureValue(eObject, eReference, resolved, -1)
                        qName = ""
                        position++
                        continue
                    }
                }
            }

            if (mustAdd) {
                references.push({
                    object: eObject,
                    feature: eReference,
                    id: id,
                    pos: position
                } as XMLReference)
            }

            qName = ""
            position++
        }

        if (position == 0) {
            this.setFeatureValue(eObject, eReference, null, -2)
        } else {
            pushAll(this._references, references)
        }
    }

    private getFeature(eObject: EObject, name: string): EStructuralFeature | null {
        const eClass = eObject.eClass()
        const eFeature = eClass.getEStructuralFeatureFromName(name)
        if (!eFeature && this._extendedMetaData) {
            for (const eFeature of eClass.getEAllStructuralFeatures()) {
                if (name === this._extendedMetaData.getName(eFeature)) return eFeature
            }
        }
        return eFeature
    }

    private getType(ePackage: EPackage, local: string): EClassifier | null | undefined {
        return this._extendedMetaData ? this._extendedMetaData.getType(ePackage, local) : ePackage.getEClassifier(local)
    }

    private getLoadFeatureKind(eFeature: EStructuralFeature): LoadFeatureKind {
        const eClassifier = eFeature.getEType()
        if (eClassifier && isEDataType(eClassifier)) {
            return eFeature.isMany() ? LoadFeatureKind.Many : LoadFeatureKind.Single
        } else if (eFeature.isMany()) {
            const eReference = eFeature as EReference
            const eOpposite = eReference.getEOpposite()
            if (!eOpposite || eOpposite.isTransient() || !eOpposite.isMany()) {
                return LoadFeatureKind.ManyAdd
            }
            return LoadFeatureKind.ManyMove
        }
        return LoadFeatureKind.Other
    }

    // the factory that builds values of eDataType, or null once a load diagnostic
    // reports why: a data type contained by no package has no factory to reach
    private factoryFor(eFeature: EStructuralFeature, eDataType: EDataType): EFactory | null {
        const ePackage = eDataType.getEPackage()
        if (!ePackage) {
            this.decodeError("Data type " + eDataType.getName() + " of feature " + eFeature.getName() + " belongs to no package")
            return null
        }
        const eFactory = ePackage.getEFactoryInstance()
        if (!eFactory) {
            this.decodeError(
                "Package " + ePackage.getNsURI() + " has no factory to build " + eDataType.getName() + " for feature " + eFeature.getName()
            )
        }
        return eFactory
    }

    // diagnostic returns a diagnostic at the current position of the parser: the location of a
    // resource without uri is empty
    private diagnostic(message: string): EDiagnostic {
        return new EDiagnosticImpl(message, this._resource.getURI()?.toString() ?? "", this.line(), this.column())
    }

    // line returns the 1-based line of the document the parser has read to: sax counts from 0
    private line(): number {
        return this._parser.line + 1
    }

    // column returns the 1-based column of the document the parser has read to: sax counts the
    // characters read on the line
    private column(): number {
        return this._parser.column + 1
    }

    // createFromString creates the value of eDataType from str, read for eFeature: a factory throws on
    // an invalid literal, which is reported as an IllegalValueDiagnostic and not set, as EMF's loader
    // reports an IllegalValueException. A factory parsing numbers with Number reads the
    // infinities of XSD (INF, -INF) and Go (+Inf, -Inf) as NaN: they are read as infinities.
    private createFromString(
        eFeature: EStructuralFeature,
        eFactory: EFactory,
        eDataType: EDataType,
        str: string
    ): { ok: boolean; value?: any } {
        try {
            const value = eFactory.createFromString(eDataType, str)
            if (typeof value === "number" && Number.isNaN(value) && /^[+-]?inf(inity)?$/i.test(str.trim())) {
                return { ok: true, value: str.trim().startsWith("-") ? -Infinity : Infinity }
            }
            return { ok: true, value: value }
        } catch (e) {
            this.error(
                new IllegalValueDiagnostic(
                    e instanceof Error ? e.message : String(e),
                    this._resource.getURI()?.toString() ?? "",
                    this.line(),
                    this.column(),
                    eFeature,
                    eDataType,
                    str
                )
            )
            return { ok: false }
        }
    }

    // setObjectID gives id to eObject, an object of the document (xmi:id): the references of the
    // document resolve it, and the object id manager of the resource, if any, registers it
    protected setObjectID(eObject: EObject, id: string) {
        if (!this._ids) this._ids = new Map<string, EObject>()
        this._ids.set(id, eObject)
        const idManager = this._resource.getObjectIDManager()
        if (idManager) {
            try {
                idManager.setID(eObject, id)
            } catch (e) {
                this.decodeError(e instanceof Error ? e.message : String(e))
            }
        }
    }

    // getEObject returns the object of the document with id or fragment: an id set by setObjectID,
    // else the object of the resource
    private getEObject(id: string): EObject | null {
        const eObject = this._ids?.get(id)
        if (eObject) {
            return eObject
        }
        // the root decodeObject decodes is in no resource: a fragment path is resolved in its tree, as
        // the resource would resolve it with that root as its first one (soft.go audit F11)
        if (this._objectRoot && id.startsWith("/")) {
            const inTree = getObjectByPath(this._objectRoot, id)
            if (inTree) {
                return inTree
            }
        }
        return this._resource.getEObject(id)
    }

    protected decodeError(message: string) {
        this.error(this.diagnostic(message))
    }

    private handleUnknownFeature(name: string) {
        this.decodeError("Feature " + name + " not found")
    }

    private handleUnknownPackage(name: string, uri: string) {
        this.decodeError("Package {'" + name + "'='" + uri + "'} not found" + this.getLocationError(uri))
    }

    private handleUnknownURI(uri: string) {
        this.decodeError("URI " + uri + " not found" + this.getLocationError(uri))
    }

    private getLocationError(uri: string): string {
        const reason = this._locationErrors.get(uri)
        return reason ? " (schema location " + reason + ")" : ""
    }

    private error(diagnostic: EDiagnostic) {
        this._errorFn(diagnostic)
    }
}

// getObjectByPath returns the object of the fragment path in the tree of root, the first root of the
// path ("//@books.0" or "/0/@books.0"), or null.
function getObjectByPath(root: EObject, path: string): EObject | null {
    const segments = path.split("/").slice(1)
    if (segments[0] != "" && segments[0] != "0") {
        return null
    }
    let eObject: EObject | null = root
    for (const segment of segments.slice(1)) {
        eObject = (eObject as EObjectInternal).eObjectForFragmentSegment(segment)
        if (!eObject) {
            return null
        }
    }
    return eObject
}
