// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Mutex, MutexInterface } from "async-mutex"
import { CODEC_TEXT_OPTION } from "./ECodec.js"
import { getCodecRegistry } from "./ECodecRegistry.js"
import { EEncoder } from "./EEncoder.js"
import {
    AbstractNotification,
    EAllContentsIterator,
    AbstractNotifyingList,
    BasicEList,
    BufferLike,
    ECodecRegistry,
    EcoreUtils,
    EDecoder,
    EDiagnostic,
    EDiagnosticImpl,
    EList,
    ENotificationChain,
    ENotifier,
    ENotifierImpl,
    ENotifyingList,
    EObject,
    EObjectIDManager,
    checkSameRootImplementation,
    EObjectInternal,
    EObjectList,
    EResource,
    EResourceConstants,
    EResourceInternal,
    EResourceListener,
    EResourceSet,
    EStructuralFeature,
    EURIConverter,
    EventType,
    getURIConverterRegistry,
    NotificationChain,
    ReadableStreamLike,
    URI
} from "./internal.js"
import { ensureAsyncIterable } from "./utils/Stream.js"
import { ensureUint8Array } from "./utils/TypedArray.js"
import { utf8Count, utf8Decode, utf8Encode } from "./utils/UTF8.js"

// withTextOption returns options with CODEC_TEXT_OPTION: a string is a text, whatever encoding the
// document declares
function withTextOption(options?: Map<string, any>): Map<string, any> {
    const textOptions = new Map<string, any>(options ?? [])
    textOptions.set(CODEC_TEXT_OPTION, true)
    return textOptions
}

class ResourceNotification extends AbstractNotification {
    private _notifier: ENotifier
    private _featureID: number

    constructor(notifier: ENotifier, featureID: number, eventType: EventType, oldValue: any, newValue: any, position: number = -1) {
        super(eventType, oldValue, newValue, position)
        this._notifier = notifier
        this._featureID = featureID
    }

    getNotifier(): ENotifier {
        return this._notifier
    }

    getFeature(): EStructuralFeature | null {
        return null
    }

    getFeatureID(): number {
        return this._featureID
    }
}

class ResourceContents extends AbstractNotifyingList<EObject> implements EObjectList<EObject> {
    private _resource: EResourceImpl

    constructor(resource: EResourceImpl) {
        super()
        this._resource = resource
    }

    getNotifier(): ENotifier {
        return this._resource
    }

    getFeature(): EStructuralFeature | null {
        return null
    }

    getFeatureID(): number {
        return EResourceConstants.RESOURCE__CONTENTS
    }

    getUnResolvedList(): EList<EObject> {
        return this
    }

    protected inverseAdd(eObject: EObject, notifications: ENotificationChain | null): ENotificationChain | null {
        checkSameRootImplementation(this.toArray(), eObject)
        const n = (eObject as EObjectInternal).eSetResource(this._resource, notifications)
        this._resource.attached(eObject)
        return n
    }

    protected inverseRemove(eObject: EObject, notifications: ENotificationChain | null): ENotificationChain | null {
        this._resource.detached(eObject)
        const n = (eObject as EObjectInternal).eSetResource(null, notifications)
        return n
    }

    protected didAdd(index: number, e: EObject): void {
        super.didAdd(index, e)
        if (index == this.size() - 1) {
            this.loaded()
        }
    }

    protected didRemove(index: number, e: EObject): void {
        super.didRemove(index, e)
        if (this.size() == 0) {
            this.unloaded()
        }
    }

    protected didClear(elements: EObject[]): void {
        super.didClear(elements)
        this.unloaded()
    }

    private loaded(): void {
        if (!this._resource.isLoaded()) {
            const n = this._resource.basicSetLoaded(true, null)
            if (n) {
                n.dispatch()
            }
        }
    }

    private unloaded(): void {
        if (this._resource.isLoaded()) {
            const n = this._resource.basicSetLoaded(false, null)
            if (n) {
                n.dispatch()
            }
        }
    }
}

export class EResourceImpl extends ENotifierImpl implements EResourceInternal {
    private _uri: URI | null = null
    private _objectIDManager: EObjectIDManager | null = null
    private _isLoaded: boolean = false
    private _isLoading: boolean = false
    private _resourceSet: EResourceSet | null = null
    private _contents: EList<EObject> | null = null
    private _errors: EList<EDiagnostic> | null = null
    private _warnings: EList<EDiagnostic> | null = null
    private _listeners: EList<EResourceListener> | null = null
    private _mutex: Mutex = new Mutex()

    // maps intrinsic ids to objects when no EObjectIDManager is set: filled by a scan,
    // kept on attach and detach, and rebuilt by the next scan when a lookup misses
    private _idIndex: Map<string, EObject> | null = null
    // the key of each object of the id index
    private _idIndexKeys: Map<EObject, string> | null = null
    // set by a scan that met no object whose class declares an id attribute: until such an object
    // is attached, a rescan finds nothing whatever was renamed
    private _idless: boolean = false
    // set when an object whose class declares an id attribute is attached without id: its id, set
    // later (a decoder attaching it before setting its attributes), is found by a rescan only, which
    // a miss while loading does then
    private _unindexed: boolean = false

    getURI(): URI | null {
        return this._uri
    }

    setURI(uri: URI) {
        const oldURI = this._uri
        this._uri = uri
        const resourceSet = this._resourceSet as any
        if (resourceSet && typeof resourceSet.resourceURIChanged === "function") {
            resourceSet.resourceURIChanged(this, uri)
        }
        if (this.eNotificationRequired()) {
            this.eNotify(new ResourceNotification(this, EResourceConstants.RESOURCE__URI, EventType.SET, oldURI, uri, -1))
        }
    }

    getObjectIDManager() {
        return this._objectIDManager
    }

    setObjectIDManager(eObjectIDManager: EObjectIDManager | null) {
        this._objectIDManager = eObjectIDManager
    }

    isLoaded() {
        return this._isLoaded
    }

    isLoading() {
        return this._isLoading
    }

    protected setLoading(isLoading: boolean): void {
        this._isLoading = isLoading
    }

    protected lock(): Promise<MutexInterface.Releaser> {
        return this._mutex.acquire()
    }

    protected unlock(): void {
        this._mutex.release()
    }

    eResourceSet(): EResourceSet | null {
        return this._resourceSet
    }

    eContents(): EList<EObject> {
        if (!this._contents) this._contents = new ResourceContents(this)
        return this._contents
    }

    eAllContents(): IterableIterator<EObject> {
        return this.eAllContentsResolve(this, true)
    }

    getEObject(uriFragment: string): EObject | null {
        let id = uriFragment
        if (uriFragment.length > 0) {
            if (uriFragment.charAt(0) == "/") {
                let path = uriFragment.split("/")
                path = path.splice(1)
                return this.getObjectByPath(path)
            } else if (uriFragment.charAt(uriFragment.length - 1) == "?") {
                // "id?query?": the id ends at the "?" before the last one
                const index = uriFragment.slice(0, -1).lastIndexOf("?")
                if (index > 0) id = uriFragment.slice(0, index)
            }
        }
        return this.getObjectByID(id)
    }

    getURIFragment(eObject: EObject): string {
        let id = EcoreUtils.getEObjectID(eObject)
        if (id.length > 0) {
            return id
        } else {
            let internalEObject = eObject as EObjectInternal
            if (internalEObject.eInternalResource() == this) {
                id = this.getIDForObject(eObject)
                return id.length > 0 ? id : "/" + this.getURIFragmentRootSegment(eObject)
            } else {
                const fragmentPath: string[] = []
                let isContained = false
                for (
                    let eContainer = internalEObject.eInternalContainer() as EObjectInternal;
                    eContainer != null;
                    eContainer = internalEObject.eInternalContainer() as EObjectInternal
                ) {
                    id = this.getIDForObject(eObject)
                    if (id.length == 0) {
                        // an object with a container has a containing feature
                        fragmentPath.unshift(eContainer.eURIFragmentSegment(internalEObject.eContainingFeature()!, internalEObject))
                    }
                    internalEObject = eContainer
                    if (eContainer.eInternalResource() == this) {
                        isContained = true
                        break
                    }
                }
                if (!isContained) {
                    return "/-1"
                }
                if (id.length == 0) {
                    fragmentPath.unshift(this.getURIFragmentRootSegment(internalEObject))
                } else {
                    fragmentPath.unshift("?" + id)
                }
                fragmentPath.unshift("")
                return fragmentPath.join("/")
            }
        }
    }

    getErrors(): EList<EDiagnostic> {
        if (!this._errors) {
            this._errors = new BasicEList<EDiagnostic>()
        }
        return this._errors
    }

    getWarnings(): EList<EDiagnostic> {
        if (!this._warnings) {
            this._warnings = new BasicEList<EDiagnostic>()
        }
        return this._warnings
    }

    getResourceListeners(): EList<EResourceListener> {
        if (!this._listeners) {
            this._listeners = new BasicEList<EResourceListener>()
        }
        return this._listeners
    }

    async load(options?: Map<string, any>): Promise<void> {
        if (!this._isLoaded) {
            const uriConverter = this.getURIConverter()
            // a resource without uri has nothing to load from (soft.go)
            if (uriConverter && this._uri) {
                let s: ReadableStreamLike<BufferLike> | null
                try {
                    s = await uriConverter.createReadStream(this._uri)
                } catch (err) {
                    this.readerFailed(err)
                    throw err
                }
                if (s) {
                    await this.doLoadFromStream(s, options)
                }
            }
        }
    }

    async loadFromStream(stream: ReadableStreamLike<BufferLike>, options?: Map<string, any>): Promise<void> {
        await this.doLoadFromStream(stream, options)
    }

    protected async doLoadFromStream(stream: ReadableStreamLike<BufferLike>, options?: Map<string, any>): Promise<void> {
        const release = await this._mutex.acquire()
        try {
            if (!this._isLoaded) {
                const codecs = this.getCodecRegistry()

                // find codec
                const codec = codecs.getCodec(this._uri)
                if (!codec) {
                    const uri = this._uri?.toString() ?? ""
                    const msg = `Unable to find decoder for ':${uri}'`
                    this.loadFailed(msg)
                    throw new Error(msg)
                }

                // find decoder
                const decoder = codec.newDecoder(this, options)
                if (!decoder) {
                    const uri = this._uri?.toString() ?? ""
                    const msg = `Unable to find codec for ':${uri}'`
                    this.loadFailed(msg)
                    throw new Error(msg)
                }

                this.setLoading(true)
                const n = this.basicSetLoaded(true, null)
                const iterable = ensureAsyncIterable(stream)
                try {
                    await decoder.decodeAsync(iterable)
                } catch (err) {
                    this.decodeFailed(err)
                } finally {
                    this.setLoading(false)
                    if (n) {
                        n.dispatch()
                    }
                }
            }
        } finally {
            release()
        }
    }

    loadSync(options?: Map<string, any>) {
        if (!this._isLoaded) {
            const uriConverter = this.getURIConverter()
            // a resource without uri has nothing to load from (soft.go)
            if (uriConverter && this._uri) {
                let buffer: BufferLike | null
                try {
                    buffer = uriConverter.readSync(this._uri)
                } catch (err) {
                    this.readerFailed(err)
                    throw err
                }
                if (buffer) {
                    this.loadFromBuffer(buffer, options)
                }
            }
        }
    }

    loadFromBuffer(buffer: BufferLike, options?: Map<string, any>) {
        if (!this._isLoaded) {
            const codecs = this.getCodecRegistry()

            //find codec
            const codec = codecs.getCodec(this._uri)
            if (!codec) {
                const uri = this._uri?.toString() ?? ""
                const msg = `Unable to find codec for ':${uri}'`
                this.loadFailed(msg)
                throw new Error(msg)
            }

            // find decoder
            const decoder = codec.newDecoder(this, options)
            if (!decoder) {
                const uri = this._uri?.toString() ?? ""
                const msg = `Unable to find decoder for ':${uri}'`
                this.loadFailed(msg)
                throw new Error(msg)
            }

            // decode from bytes
            this.setLoading(true)
            const n = this.basicSetLoaded(true, null)
            const array = ensureUint8Array(buffer)
            try {
                this.doLoadFromBytes(decoder, array)
            } catch (err) {
                this.decodeFailed(err)
            } finally {
                this.setLoading(false)
                if (n) {
                    n.dispatch()
                }
            }
        }
    }

    // decodeFailed handles a decoding that threw. The errors of the document are in the errors of the
    // resource, which the decoder failed with: the load succeeds, the caller reads them in getErrors,
    // the same for every load (soft.ts audit B07). Any other failure, a stream that cannot be read,
    // is added to the errors and thrown, as the failure to create the reader. The resource stays
    // loaded, and its IS_LOADED notification is sent, either way.
    private decodeFailed(err: unknown): void {
        if (this._errors?.contains(err as EDiagnostic)) {
            return
        }
        const message = err instanceof Error ? err.message : String(err)
        this.getErrors().add(new EDiagnosticImpl(message, this._uri?.toString() ?? "", 0, 0))
        throw err
    }

    // readerFailed makes the resource loaded with the failure to create its reader as its error
    private readerFailed(err: unknown): void {
        const message = err instanceof Error ? err.message : String(err)
        this.loadFailed(`Unable to create reader for '${this._uri?.toString() ?? ""}' :${message}`)
    }

    // loadFailed makes the resource loaded, with message as its only error, as EMF ResourceImpl.load
    // does when the input stream cannot be created, before it rethrows: the load is attempted once,
    // it was attempted again at each lookup of the resource in its set, each proxy resolution
    // (soft.go audit D05). A caller that wants to retry calls unload then load.
    private loadFailed(message: string): void {
        const n = this.basicSetLoaded(true, null)
        this._warnings?.clear()
        const errors = this.getErrors()
        errors.clear()
        errors.add(new EDiagnosticImpl(message, this._uri?.toString() ?? "", 0, 0))
        if (n) {
            n.dispatch()
        }
    }

    loadFromString(s: string, options?: Map<string, any>) {
        const byteLength = utf8Count(s)
        const bytes = new Uint8Array(byteLength)
        utf8Encode(s, bytes, 0)
        this.loadFromBuffer(bytes, withTextOption(options))
    }

    protected doLoadFromBytes(decoder: EDecoder, buffer: BufferLike): void {
        decoder.decode(buffer)
    }

    unload(): void {
        if (this._isLoaded) {
            const n = this.basicSetLoaded(false, null)
            this.doUnload()
            if (n) {
                n.dispatch()
            }
        }
    }

    // doUnload unloads the resource as EMF ResourceImpl.doUnload: its contents are cleared, which
    // detaches them, then each former object of the resource is made a proxy of its uri, and loses
    // its adapters (unloaded). The objects were dropped without being told, and kept answering the
    // resource (soft.go audit D06).
    protected doUnload(): void {
        const objects: EObjectInternal[] = []
        const fragments: string[] = []
        if (this._contents && !this._contents.isEmpty()) {
            // the fragments of the objects while they are in the resource
            for (const eObject of this.eAllContentsResolve(this, false)) {
                if (eObject.eResource() === this) {
                    objects.push(eObject as EObjectInternal)
                    fragments.push(this.getURIFragment(eObject))
                }
            }
            this._contents.clear()
        }
        objects.forEach((eObject, i) => this.unloadedObject(eObject, fragments[i]))
        this._errors = null
        this._warnings = null
        this._objectIDManager?.clear()
        this._idIndex = null
        this._idIndexKeys = null
    }

    // unloadedObject makes eObject, of fragment in the resource before its unload, a proxy, and removes
    // its adapters, as EMF ResourceImpl.unloaded.
    private unloadedObject(eObject: EObjectInternal, fragment: string): void {
        // the uri of an unresolved containment proxy is kept
        if (!eObject.eIsProxy() && this._uri) {
            eObject.eSetProxyURI(this._uri.withFragment(fragment))
        }
        eObject.eAdapters().clear()
    }

    async save(options?: Map<string, any>): Promise<void> {
        const uriConverter = this.getURIConverter()
        if (!uriConverter) throw new Error(`Unable to find converter for ':${this._uri}'`)
        // a resource without uri has nowhere to save to (soft.go)
        if (!this._uri) return
        // the encoder before the stream: a resource no codec can encode leaves the file as it was
        const encoder = this.newEncoder(options)
        const s = await uriConverter.createWriteStream(this._uri)
        if (s) {
            // a failed encoding aborts the stream: the file handler then leaves the file as it was
            try {
                await encoder.encodeAsync(this, s)
            } catch (err) {
                await s.abort(err).catch(() => {})
                throw err
            }
            await s.close()
        }
    }

    async saveToStream(stream: WritableStream, options?: Map<string, any>): Promise<void> {
        await this.doSaveToStream(stream, options)
    }

    protected async doSaveToStream(stream: WritableStream, options?: Map<string, any>): Promise<void> {
        await this.newEncoder(options).encodeAsync(this, stream)
    }

    // the encoder of the codec of the uri of the resource; with none, the error is the error of the
    // resource and is thrown
    private newEncoder(options?: Map<string, any>): EEncoder {
        const codecs = this.getCodecRegistry()
        const codec = codecs.getCodec(this._uri)
        if (!codec) {
            const uri = this._uri?.toString() ?? ""
            const msg = `Unable to find codec for ':${uri}'`
            const errors = this.getErrors()
            errors.clear()
            errors.add(new EDiagnosticImpl(msg, uri, 0, 0))
            throw new Error(msg)
        }
        const encoder = codec.newEncoder(this, options)
        if (!encoder) {
            const uri = this._uri?.toString() ?? ""
            const msg = `Unable to find encoder for ':${uri}'`
            const errors = this.getErrors()
            errors.clear()
            errors.add(new EDiagnosticImpl(msg, uri, 0, 0))
            throw new Error(msg)
        }
        return encoder
    }

    saveSync(options?: Map<string, any>) {
        const uriConverter = this.getURIConverter()
        // a resource without uri has nowhere to save to (soft.go)
        if (uriConverter && this._uri) {
            // a failed encoding writes nothing: its error is in the errors of the resource
            const buffer = this.saveToBuffer(options)
            if (buffer) {
                uriConverter.writeSync(this._uri, buffer)
            }
        }
    }

    saveToString(options?: Map<string, any>): string {
        const buffer = this.saveToBuffer(withTextOption(options))
        return buffer ? utf8Decode(buffer, 0, buffer.length) : ""
    }

    saveToBuffer(options?: Map<string, any>): Uint8Array | null {
        return this.doSaveToBytes(this.newEncoder(options))
    }

    protected doSaveToBytes(encoder: EEncoder): Uint8Array | null {
        const r = encoder.encode(this)
        if (r.isOk()) {
            return r.value
        }
        // the error of the encoding is an error of the resource, as in soft.go: the xml encoder has added
        // it already
        const error = r.error
        const errors = this.getErrors()
        if (!errors.contains(error as EDiagnostic)) {
            const uri = this._uri?.toString() ?? ""
            errors.add(new EDiagnosticImpl(error instanceof Error ? error.message : String(error), uri, 0, 0))
        }
        return null
    }

    protected isAttachedDetachedRequired(): boolean {
        return this._objectIDManager != null || this._idIndex != null || (this._listeners != null && !this._listeners.isEmpty())
    }

    // attached attaches object and its proper contents, as EMF ResourceImpl.attached: a content directly
    // in another resource, through a cross-resource containment, is not attached, nor its contents
    attached(object: EObject): void {
        if (this.isAttachedDetachedRequired()) {
            this.doAttached(object)
            for (const eChild of EAllContentsIterator.ofObjectProper(object)) {
                this.doAttached(eChild)
            }
        }
    }

    protected doAttached(object: EObject): void {
        if (this._objectIDManager) this._objectIDManager.register(object)
        this.indexAttached(object)
        if (this._listeners) {
            for (const listener of this._listeners) {
                listener.attached(object)
            }
        }
    }

    // detached detaches object and its proper contents, as EMF ResourceImpl.detached
    detached(object: EObject): void {
        if (this.isAttachedDetachedRequired()) {
            this.doDetached(object)
            for (const eChild of EAllContentsIterator.ofObjectProper(object)) {
                this.doDetached(eChild)
            }
        }
    }

    protected doDetached(object: EObject): void {
        if (this._objectIDManager) this._objectIDManager.unRegister(object)
        this.indexDetached(object)
        if (this._listeners) {
            for (const listener of this._listeners) {
                listener.detached(object)
            }
        }
    }

    basicSetLoaded(isLoaded: boolean, msgs: ENotificationChain | null): ENotificationChain | null {
        let notifications = msgs
        const oldLoaded = this._isLoaded
        this._isLoaded = isLoaded
        if (this.eNotificationRequired()) {
            if (!notifications) {
                notifications = new NotificationChain()
            }
            notifications.add(
                new ResourceNotification(this, EResourceConstants.RESOURCE__IS_LOADED, EventType.SET, oldLoaded, this._isLoaded)
            )
        }
        return notifications
    }

    basicSetResourceSet(resourceSet: EResourceSet | null, msgs: ENotificationChain | null): ENotificationChain | null {
        let notifications = msgs
        const oldResourseSet = this._resourceSet
        if (oldResourseSet) {
            const list = oldResourseSet.getResources() as ENotifyingList<EResource>
            notifications = list.removeWithNotification(this, notifications)
        }
        this._resourceSet = resourceSet
        if (this.eNotificationRequired()) {
            if (!notifications) {
                notifications = new NotificationChain()
            }
            notifications.add(
                new ResourceNotification(this, EResourceConstants.RESOURCE__RESOURCE_SET, EventType.SET, oldResourseSet, this._resourceSet)
            )
        }
        return notifications
    }

    // eAllContentsResolve walks the roots of this resource and their contents, or the contents of an
    // object of it
    private eAllContentsResolve(root: EResource | EObject, resolve: boolean): IterableIterator<EObject> {
        return root === this
            ? EAllContentsIterator.ofRoots(this.eContents(), resolve)
            : EAllContentsIterator.ofObject(root as EObject, resolve)
    }

    private getObjectByID(id: string): EObject | null {
        if (this._objectIDManager) {
            // a miss is looked up in the id attributes of the contents, as EMF
            // XMLResourceImpl.getEObjectByID: getURIFragment gives the intrinsic id of an object
            // first, which the manager does not know (soft.go audit D08)
            const eObject = this._objectIDManager.getEObject(id)
            if (eObject) return eObject
        }

        const eObject = this._idIndex?.get(id)
        if (eObject && EcoreUtils.getEObjectID(eObject) == id) return eObject
        // while loading, the objects are indexed as they are attached: a missing id is a forward
        // reference, which a rescan would not find either (and would make loading quadratic),
        // unless an object was attached before its id was set (soft.go audit D07); nor would a
        // rescan of a tree without id attribute
        if (!eObject && this._idIndex && ((this._isLoading && !this._unindexed) || this._idless)) return null

        // a miss or a stale entry: rescan, keeping the first object of the tree for each id. As
        // the id of an object can change without notifying the resource, a miss can't be trusted
        const index = new Map<string, EObject>()
        const keys = new Map<EObject, string>()
        let idless = true
        for (const eObject of this.eAllContentsResolve(this, false)) {
            if (idless && eObject.eClass().getEIDAttribute()) {
                idless = false
            }
            const objectID = EcoreUtils.getEObjectID(eObject)
            if (objectID && !index.has(objectID)) {
                index.set(objectID, eObject)
                keys.set(eObject, objectID)
            }
        }
        this._idIndex = index
        this._idIndexKeys = keys
        this._idless = idless
        // the ids set since the attach of their objects are indexed
        this._unindexed = false
        return index.get(id) ?? null
    }

    private indexAttached(object: EObject) {
        if (this._idIndex) {
            const hasIDAttribute = object.eClass().getEIDAttribute() != null
            if (hasIDAttribute) {
                this._idless = false
            }
            const id = EcoreUtils.getEObjectID(object)
            if (id) {
                if (!this._idIndex.has(id)) {
                    this._idIndex.set(id, object)
                    // the keys are built with the index
                    this._idIndexKeys!.set(object, id)
                }
            } else if (hasIDAttribute) {
                this._unindexed = true
            }
        }
    }

    private indexDetached(object: EObject) {
        if (this._idIndex) {
            // the key the object was indexed with: its id may have changed since
            // the keys are built with the index
            const idIndexKeys = this._idIndexKeys!
            const id = idIndexKeys.get(object)
            if (id !== undefined) {
                if (this._idIndex.get(id) == object) this._idIndex.delete(id)
                idIndexKeys.delete(object)
            }
        }
    }

    private getIDForObject(eObject: EObject): string {
        const id = this._objectIDManager?.getID(eObject)
        return id !== undefined && id !== null ? String(id) : EcoreUtils.getEObjectID(eObject)
    }

    private getObjectByPath(uriFragmentPath: string[]): EObject | null {
        let eObject: EObject | null = null
        if (!uriFragmentPath || uriFragmentPath.length == 0) eObject = this.getObjectForRootSegment("")
        else eObject = this.getObjectForRootSegment(uriFragmentPath[0])

        for (let i = 1; i < uriFragmentPath.length && eObject != null; i++)
            eObject = (eObject as EObjectInternal).eObjectForFragmentSegment(uriFragmentPath[i])

        return eObject
    }

    private getObjectForRootSegment(rootSegment: string): EObject | null {
        let pos = 0
        if (rootSegment.length > 0) {
            if (rootSegment.charAt(0) == "?") return this.getObjectByID(rootSegment.slice(1))
            // a root segment that is not an index designates no object
            else if (!/^\d+$/.test(rootSegment)) return null
            else pos = Number(rootSegment)
        }

        if (pos >= 0 && pos < this.eContents().size()) return this.eContents().get(pos)

        return null
    }

    private getURIFragmentRootSegment(eObject: EObject): string {
        const contents = this.eContents()
        if (contents.size() > 1) {
            return contents.indexOf(eObject).toString()
        } else {
            return ""
        }
    }

    private getURIConverter(): EURIConverter {
        return this._resourceSet ? this._resourceSet.getURIConverter() : getURIConverterRegistry()
    }

    private getCodecRegistry(): ECodecRegistry {
        return this._resourceSet ? this._resourceSet.getCodecRegistry() : getCodecRegistry()
    }
}
