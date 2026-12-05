// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    BufferLike,
    ECodec,
    EPackage,
    EResource,
    EResourceSet,
    EResourceSetImpl,
    ExtendedMetaData,
    getEcorePackage,
    isEResourceSet,
    ReadableStreamLike,
    URI,
    XMLCodec,
    XMLOptions
} from "./internal.js"

export class XMLProcessor {
    private _extendMetaData: ExtendedMetaData = new ExtendedMetaData()
    private _packages: EPackage[] = []
    private _resourceSet?: EResourceSet
    // the resource set was given to the constructor: the resources loaded from a stream stay in it
    private _isGivenResourceSet = false

    /**
     * Creates a processor of the given packages, or one that loads into the given resource set, so
     * that the documents it loads resolve their references in it. The resources load, loadSync and
     * loadFromStream create stay in that resource set until the caller removes them.
     */
    constructor(input: EPackage[] | EResourceSet) {
        if (isEResourceSet(input)) {
            this._resourceSet = input
            this._isGivenResourceSet = true
        } else {
            this._packages = input
        }
    }

    getResourceSet(): EResourceSet {
        if (!this._resourceSet) {
            this._resourceSet = this.createResourceSet(this._packages)
        }
        return this._resourceSet
    }

    async load(uri: URI, options?: Map<string, any>): Promise<EResource> {
        const rs = this.getResourceSet()
        const r = rs.createResource(uri)
        let o = new Map<string, any>([[XMLOptions.EXTENDED_META_DATA, this._extendMetaData]])
        if (options) o = new Map([...Array.from(o.entries()), ...Array.from(options.entries())])
        await r.load(o)
        return r
    }

    // streamExtension is the extension of the uri of the resources loaded from a stream, which
    // chooses their codec: xml, xmi for an XMIProcessor (soft.ts audit D21)
    protected streamExtension(): string {
        return "xml"
    }

    // newStreamCodec is the codec of streamExtension, registered in a resource set that has none
    protected newStreamCodec(): ECodec {
        return new XMLCodec()
    }

    /**
     * Loads the document of the stream into a new resource of uri file:///*.xml, file:///*.xmi
     * for an XMIProcessor, whose codec is registered in the resource set if it has none. A processor of
     * packages loads each stream into a new resource set, as EMF XMLProcessor.load does, so that it
     * does not keep every document it reads (audit B17). A processor of a given resource set loads
     * into that set, where the resource stays, as every resource loaded from a stream, all with the
     * same uri: remove it from the set when it is no longer needed.
     */
    async loadFromStream(stream: ReadableStreamLike<BufferLike>, options?: Map<string, any>): Promise<EResource> {
        const rs = this._isGivenResourceSet ? this.getResourceSet() : this.createResourceSet(this._packages)
        const uri = new URI("file:///*." + this.streamExtension())
        const codecs = rs.getCodecRegistry()
        if (!codecs.getCodec(uri)) {
            codecs.getExtensionToCodecMap().set(this.streamExtension(), this.newStreamCodec())
        }
        const r = rs.createResource(uri)
        let o = new Map<string, any>([[XMLOptions.EXTENDED_META_DATA, this._extendMetaData]])
        if (options) o = new Map([...Array.from(o.entries()), ...Array.from(options.entries())])
        await r.loadFromStream(stream, o)
        return r
    }

    loadSync(uri: URI, options?: Map<string, any>): EResource {
        const rs = this.getResourceSet()
        const r = rs.createResource(uri)
        let o = new Map<string, any>([[XMLOptions.EXTENDED_META_DATA, this._extendMetaData]])
        if (options) o = new Map([...Array.from(o.entries()), ...Array.from(options.entries())])
        r.loadSync(o)
        return r
    }

    save(resource: EResource, options?: Map<string, any>): Promise<void> {
        return resource.save(options)
    }

    saveToStream(resource: EResource, stream: WritableStream, options?: Map<string, any>): Promise<void> {
        return resource.saveToStream(stream, options)
    }

    saveToString(resource: EResource, options?: Map<string, any>): string {
        return resource.saveToString(options)
    }

    private createResourceSet(packages: EPackage[]): EResourceSet {
        const rs = new EResourceSetImpl()
        const packageRegistry = rs.getPackageRegistry()
        packageRegistry.registerPackage(getEcorePackage())
        if (packages) {
            packages.forEach((p) => {
                packageRegistry.registerPackage(p)
            })
        }
        return rs
    }
}
