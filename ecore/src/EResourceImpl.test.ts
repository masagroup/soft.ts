import { instance, mock, verify, when } from "ts-mockito"
import { describe, expect, test, vi } from "vitest"
import {
    AbstractEAdapter,
    BinaryDecoder,
    CODEC_TEXT_OPTION,
    createFileURI,
    DynamicEObjectImpl,
    EAttribute,
    EClass,
    ECodec,
    ECodecRegistry,
    EcoreUtils,
    EDecoder,
    EEncoder,
    EList,
    EObject,
    EObjectInternal,
    ENotification,
    EReference,
    EResource,
    EResourceConstants,
    EResourceImpl,
    EResourceListener,
    EResourceSetImpl,
    EURIConverter,
    EURIConverterImpl,
    EURIHandler,
    getEcoreFactory,
    getEcorePackage,
    IncrementalIDManager,
    isEResource,
    UNBOUNDED_MULTIPLICITY,
    URI,
    UUIDManager,
    XMLEncoder,
    XMLOptions
} from "./internal.js"
import fs from "fs"
import os from "os"
import path from "path"
import { Encoder } from "./msgpack/Encoder.js"
import { createModel } from "./testing/CodecRegressions.js"
import { Err, Ok } from "ts-results-es"
import { newLinksResourceSet } from "./testing/EResourceNoURI.js"

describe("EResourceImpl", () => {
    test("isEResource", () => {
        const r = new EResourceImpl()
        expect(isEResource(r)).toBe(true)

        const primitives = [42, "string", true, false, null, undefined, Symbol("sym"), 100n]
        for (const p of primitives) {
            expect(isEResource(p as any)).toBe(false)
        }
    })
    test("listeners", () => {
        const r = new EResourceImpl()
        const mockObject = mock<EObject>()
        const object = instance(mockObject)
        const mockListener = mock<EResourceListener>()
        const listener = instance(mockListener)
        r.getResourceListeners().add(listener)

        // an object of no containment: the walk of its contents reads the features of its class
        when(mockObject.eClass()).thenReturn(getEcorePackage().getEObject())
        r.attached(object)
        verify(mockListener.attached(object)).once()
        r.detached(object)
        verify(mockListener.detached(object)).once()
    })

    // unload detaches the contents of the resource and makes them proxies, as EMF ResourceImpl.doUnload:
    // the contents were dropped without telling the objects, which kept answering the resource, and
    // the listeners, which kept indexing them (soft.go audit D06)
    test("unloadDetachesContents", () => {
        const node = getEcoreFactory().createEClass()
        node.setName("Node")
        const children = getEcoreFactory().createEReference()
        children.setName("children")
        children.setEType(node)
        children.setUpperBound(-1)
        children.setContainment(true)
        node.getEStructuralFeatures().add(children)
        getEcoreFactory().createEPackage().getEClassifiers().add(node)

        const r = new EResourceImpl()
        r.setURI(new URI("file:///a.xml"))
        const detached: EObject[] = []
        r.getResourceListeners().add({ attached: () => {}, detached: (o: EObject) => detached.push(o) })
        const root = new DynamicEObjectImpl()
        root.setEClass(node)
        const child = new DynamicEObjectImpl()
        child.setEClass(node)
        ;(root.eGet(children) as EList<EObject>).add(child)
        const adapter = new (class extends AbstractEAdapter {
            notifyChanged(): void {}
        })()
        child.eAdapters().add(adapter)
        r.eContents().add(root)
        expect(r.isLoaded()).toBe(true)

        r.unload()
        expect(r.isLoaded()).toBe(false)
        expect(r.eContents().size()).toBe(0)
        expect(root.eResource()).toBeNull()
        expect(child.eResource()).toBeNull()
        expect(detached).toEqual(expect.arrayContaining([root, child]))
        expect(detached.length).toBe(2)
        expect((root as EObjectInternal).eProxyURI()?.toString()).toBe("file:///a.xml#/")
        expect((child as EObjectInternal).eProxyURI()?.toString()).toBe("file:///a.xml#//@children.0")
        expect(child.eAdapters().isEmpty()).toBe(true)
        // eAdapters().clear() unsets the targets, as EMF AbstractEList.didClear (soft.go audit A09)
        expect(adapter.getTarget()).toBeNull()

        r.eContents().add(root)
        expect(r.eContents().size()).toBe(1)
        expect(root.eResource()).toBe(r)
    })

    // a resource whose reader cannot be created, or that no codec decodes, is loaded with the error,
    // as EMF ResourceImpl.load which sets it loaded before rethrowing: it stayed not loaded, and each
    // lookup of the resource, each proxy resolution, read the document again (soft.go audit D05)
    test.each([false, true])("loadFailedIsLoaded async=%s", async (async) => {
        let readers = 0
        const handler: EURIHandler = {
            canHandle: () => true,
            createReadStream: async () => {
                readers++
                throw new Error("no such file")
            },
            createWriteStream: async () => null,
            readSync: () => {
                readers++
                throw new Error("no such file")
            },
            writeSync: () => {}
        }
        const converter = new EURIConverterImpl()
        converter.getURIHandlers().add(handler)
        const rs = new EResourceSetImpl()
        rs.setURIConverter(converter)
        const uri = new URI("missing.xml#//@a.0")
        for (let i = 0; i < 10; i++) {
            try {
                expect(async ? await rs.getEObjectAsync(uri, true) : rs.getEObject(uri, true)).toBeNull()
            } catch (e) {
                expect(i).toBe(0)
            }
        }
        expect(readers).toBe(1)
        expect(rs.getResources().size()).toBe(1)
        const r = rs.getResources().get(0)
        expect(r.isLoaded()).toBe(true)
        expect(r.isLoading()).toBe(false)
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).message).toBe("Unable to create reader for 'missing.xml' :no such file")

        // a caller retries with unload then load
        r.unload()
        await expect(async ? r.load() : Promise.resolve().then(() => r.loadSync())).rejects.toThrow("no such file")
        expect(readers).toBe(2)
    })

    test("loadNoCodecIsLoaded", () => {
        const r = new EResourceImpl()
        r.setURI(new URI("model.nocodec"))
        expect(() => r.loadFromString("")).toThrow(/Unable to find codec/)
        expect(r.isLoaded()).toBe(true)
        expect(r.getErrors().size()).toBe(1)
        // not loaded again
        r.loadFromString("")
        expect(r.getErrors().size()).toBe(1)
    })
    // a resource attaches and detaches the proper contents of an object only, as EMF ResourceImpl.attached
    // and detached which walk getAllProperContents: an object directly in another resource, through a
    // cross-resource containment, and its contents were attached to the resource of its container
    // (soft.go audit A07)
    test("attachedSkipsObjectsOfOtherResources", () => {
        const node = getEcoreFactory().createEClass()
        node.setName("Node")
        const kids = getEcoreFactory().createEReference()
        kids.setName("kids")
        kids.setEType(node)
        kids.setUpperBound(-1)
        kids.setContainment(true)
        kids.setResolveProxies(true)
        node.getEStructuralFeatures().add(kids)
        getEcoreFactory().createEPackage().getEClassifiers().add(node)
        const newNode = () => {
            const o = new DynamicEObjectImpl()
            o.setEClass(node)
            return o
        }

        const rs = new EResourceSetImpl()
        const r1 = rs.createResource(new URI("r1.xml"))
        const r2 = rs.createResource(new URI("r2.xml"))
        const attached: EObject[] = []
        const detached: EObject[] = []
        r2.getResourceListeners().add({ attached: (o: EObject) => attached.push(o), detached: (o: EObject) => detached.push(o) })

        const container = newNode()
        const child = newNode()
        const grand = newNode()
        const sibling = newNode()
        ;(container.eGet(kids) as EList<EObject>).add(child)
        ;(container.eGet(kids) as EList<EObject>).add(sibling)
        ;(child.eGet(kids) as EList<EObject>).add(grand)
        r1.eContents().add(child)
        expect(child.eResource()).toBe(r1)

        r2.eContents().add(container)
        expect(attached).toEqual([container, sibling])

        r2.eContents().remove(container)
        expect(detached).toEqual([container, sibling])
    })
})

describe("save to file", () => {
    test.each(["xml", "bin"])("%s", async (extension) => {
        const { resourceSet, nodeClass, ePackage, name } = createModel()
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-"))
        try {
            const filePath = path.join(dir, "out." + extension)
            const uri = new URI("file:///" + filePath.replace(/\\/g, "/"))
            const eResource = resourceSet.createResource(uri)
            const eObject = ePackage.getEFactoryInstance().create(nodeClass)
            eObject.eSet(name, "saved")
            eResource.eContents().add(eObject)
            await eResource.save()
            expect(fs.statSync(filePath).size).toBeGreaterThan(0)

            const eLoaded = new EResourceSetImpl()
            eLoaded.getPackageRegistry().registerPackage(ePackage)
            const r = eLoaded.createResource(uri)
            await r.load()
            expect(r.getErrors().isEmpty()).toBeTruthy()
            expect(r.eContents().get(0).eGet(name)).toBe("saved")
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })
})

function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("fragment")
    ePackage.setNsURI("urn:fragment")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("Node")
    ePackage.getEClassifiers().add(eClass)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(eClass)
    children.setContainment(true)
    children.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const refs = f.createEReference()
    refs.setName("refs")
    refs.setEType(eClass)
    refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const tags = f.createEAttribute()
    tags.setName("tags")
    tags.setEType(getEcorePackage().getEString())
    tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
    eClass.getEStructuralFeatures().add(children)
    eClass.getEStructuralFeatures().add(refs)
    eClass.getEStructuralFeatures().add(tags)
    return { eClass, children, refs, tags, eFactory: ePackage.getEFactoryInstance()! }
}

// a fragment that designates no object finds none, and a proxy with such a fragment stays a proxy:
// each one threw in the getter that resolved the proxy, far from the load (soft.go audit A04/D03)
describe("malformed fragment", () => {
    const m = newModel()
    const rs = new EResourceSetImpl()
    const target = m.eFactory.create(m.eClass)
    ;(target.eGet(m.children) as EList<EObject>).add(m.eFactory.create(m.eClass))
    ;(target.eGet(m.tags) as EList<string>).add("x")
    const targetResource = rs.createResource(new URI("target.xml"))
    targetResource.eContents().add(target)

    test("valid", () => {
        expect(targetResource.getEObject("//@children.0")).not.toBeNull()
    })

    test.each([
        "//@nofeature",
        "//@nofeature.0",
        "//@children.-1",
        "//@children.x",
        "//@tags.0", // a many attribute: its values are not objects
        "//children.0", // no '@'
        "//",
        "/0/@children.0/"
    ])("%s", (fragment) => {
        expect(targetResource.getEObject(fragment)).toBeNull()

        const source = m.eFactory.create(m.eClass)
        const proxy = m.eFactory.create(m.eClass) as EObjectInternal
        proxy.eSetProxyURI(new URI("target.xml#" + fragment))
        ;(source.eGet(m.refs) as EList<EObject>).add(proxy)
        rs.createResource(new URI("source.xml")).eContents().add(source)
        expect((source.eGet(m.refs) as EList<EObject>).get(0)).toBe(proxy)
    })
})

describe("EResourceImpl id index", () => {
    // lookups follow ids that change, and objects attached or detached after the first lookup
    test("getEObject by id follows the model", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        const add = (value: string): EObject => {
            const o = ePackage.getEFactoryInstance().create(item)
            o.eSet(id, value)
            resource.eContents().add(o)
            return o
        }
        for (let i = 0; i < 3; i++) add("id" + i)

        const first = resource.eContents().get(0)
        expect(resource.getEObject("id0")).toBe(first)

        first.eSet(id, "renamed")
        expect(resource.getEObject("renamed")).toBe(first)
        expect(resource.getEObject("id0")).toBeNull()

        const added = add("added")
        expect(resource.getEObject("added")).toBe(added)
        resource.eContents().remove(added)
        expect(resource.getEObject("added")).toBeNull()
        expect(resource.getEObject("unknown")).toBeNull()
    })

    // a miss on a tree whose classes declare no id attribute does not rescan it, until an object with
    // an id attribute is attached
    test("getEObject scans a tree without id attribute once", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const named = factory.createEClass()
        named.setName("Named")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        named.getEStructuralFeatures().add(name)
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(named)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        for (let i = 0; i < 3; i++) {
            const o = ePackage.getEFactoryInstance().create(named)
            o.eSet(name, "n" + i)
            resource.eContents().add(o)
        }
        const internals = resource as any

        expect(resource.getEObject("n1")).toBeNull()
        expect(internals._idless).toBeTruthy()
        const scanned = internals._idIndex
        expect(resource.getEObject("n2")).toBeNull()
        expect(internals._idIndex).toBe(scanned)

        const late = ePackage.getEFactoryInstance().create(item)
        late.eSet(id, "late")
        resource.eContents().add(late)
        expect(internals._idless).toBeFalsy()
        expect(resource.getEObject("late")).toBe(late)
        late.eSet(id, "renamed")
        expect(resource.getEObject("renamed")).toBe(late)
    })

    // while loading, an object attached before its id is set is found by its id: the index, filled
    // as the objects are attached, missed it until the end of the load, and a decoder attaching an
    // object before setting its id attribute left the references to it unresolved (soft.go audit
    // D07). Once rescanned, a miss does not rescan again until an object without id is attached.
    test("getEObject while loading finds an id set after the attach", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new (class extends EResourceImpl {
            loading(isLoading: boolean): void {
                this.setLoading(isLoading)
            }
        })()
        const add = (value: string | null): EObject => {
            const o = ePackage.getEFactoryInstance().create(item)
            if (value) o.eSet(id, value)
            resource.eContents().add(o)
            return o
        }
        add("id0")
        resource.loading(true)
        expect(resource.getEObject("id0"), "the first lookup builds the index").not.toBeNull()

        const late = add(null)
        late.eSet(id, "late")
        expect(resource.getEObject("late")).toBe(late)

        const scanned = (resource as any)._idIndex
        expect(resource.getEObject("forward")).toBeNull()
        expect((resource as any)._idIndex, "a miss did not rescan").toBe(scanned)
        add("indexed")
        expect(resource.getEObject("forward")).toBeNull()
        expect((resource as any)._idIndex, "an object attached with its id is indexed").toBe(scanned)
        resource.loading(false)
    })

    // a resource with an id manager finds its objects by their intrinsic ids too, as EMF
    // XMLResourceImpl.getEObjectByID, which falls back to the id attributes when its map misses:
    // getURIFragment gives the intrinsic id first, which the manager does not know, and the
    // resource asked the manager only (soft.go audit D08)
    test.each([["uuid"], ["incremental"]])("getEObject with an id manager %s finds the intrinsic ids", (kind) => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        const manager = kind == "uuid" ? new UUIDManager() : new IncrementalIDManager()
        resource.setObjectIDManager(manager)

        const a = ePackage.getEFactoryInstance().create(item)
        resource.eContents().add(a)
        a.eSet(id, "a")
        expect(resource.getURIFragment(a)).toBe("a")
        expect(resource.getEObject("a"), "id set after the attach").toBe(a)

        const b = ePackage.getEFactoryInstance().create(item)
        b.eSet(id, "b")
        resource.eContents().add(b)
        b.eSet(id, "b2")
        expect(resource.getEObject("b2"), "new id").toBe(b)
        expect(resource.getEObject("b"), "old id").toBeNull()

        // the ids of the manager still find their objects
        expect(resource.getEObject(kind == "uuid" ? manager.getID(a).toCanonical() : String(manager.getID(a)))).toBe(a)
    })
})

function newIDModel(): { eClass: EClass; eID: EAttribute; eChildren: any } {
    const f = getEcoreFactory()
    const p = f.createEPackage()
    p.setName("p")
    p.setNsURI("urn:p")
    const eClass = f.createEClass()
    eClass.setName("Item")
    const eID = f.createEAttribute()
    eID.setName("id")
    eID.setEType(getEcorePackage().getEString())
    eID.setID(true)
    eClass.getEStructuralFeatures().add(eID)
    const eChildren = f.createEReference()
    eChildren.setName("children")
    eChildren.setEType(eClass)
    eChildren.setContainment(true)
    eChildren.setUpperBound(-1)
    eClass.getEStructuralFeatures().add(eChildren)
    p.getEClassifiers().add(eClass)
    return { eClass, eID, eChildren }
}

function newItem(eClass: EClass, eID: EAttribute, id: string): EObject {
    const o = eClass.getEPackage()!.getEFactoryInstance().create(eClass)
    o.eSet(eID, id)
    return o
}

describe("EResourceImpl id index keys", () => {
    test("lookup", () => {
        const { eClass, eID } = newIDModel()
        const r = new EResourceImpl()
        const a = newItem(eClass, eID, "a")
        const b = newItem(eClass, eID, "b")
        r.eContents().add(a)
        r.eContents().add(b)
        expect(r.getEObject("a")).toBe(a)
        expect(r.getEObject("b")).toBe(b)
        expect(r.getEObject("c")).toBeNull()
    })

    test("id changed then detached", () => {
        const { eClass, eID } = newIDModel()
        const r = new EResourceImpl()
        const o = newItem(eClass, eID, "a")
        r.eContents().add(o)
        expect(r.getEObject("a")).toBe(o)
        o.eSet(eID, "b")
        r.eContents().remove(o)
        // the detached object is not found anymore, even with its first id
        o.eSet(eID, "a")
        expect(r.getEObject("a")).toBeNull()
        expect(r.getEObject("b")).toBeNull()
    })

    test("id changed while attached", () => {
        const { eClass, eID } = newIDModel()
        const r = new EResourceImpl()
        const o = newItem(eClass, eID, "a")
        r.eContents().add(o)
        expect(r.getEObject("a")).toBe(o)
        o.eSet(eID, "b")
        expect(r.getEObject("b")).toBe(o)
        expect(r.getEObject("a")).toBeNull()
    })

    test("children attached and detached", () => {
        const { eClass, eID, eChildren } = newIDModel()
        const r = new EResourceImpl()
        const root = newItem(eClass, eID, "root")
        r.eContents().add(root)
        expect(r.getEObject("root")).toBe(root)
        const child = newItem(eClass, eID, "child")
        ;(root.eGet(eChildren) as any).add(child)
        expect(r.getEObject("child")).toBe(child)
        ;(root.eGet(eChildren) as any).remove(child)
        expect(r.getEObject("child")).toBeNull()
    })

    test("duplicate ids keep the first object", () => {
        const { eClass, eID } = newIDModel()
        const r = new EResourceImpl()
        const o1 = newItem(eClass, eID, "a")
        const o2 = newItem(eClass, eID, "a")
        r.eContents().add(o1)
        r.eContents().add(o2)
        expect(r.getEObject("a")).toBe(o1)
        r.eContents().remove(o1)
        expect(r.getEObject("a")).toBe(o2)
    })
})

// a resource whose codec is codec
function newResource(codec: ECodec): EResource {
    const rs = new EResourceSetImpl()
    rs.setCodecRegistry({ getCodec: () => codec } as unknown as ECodecRegistry)
    return rs.createResource(new URI("test.t"))
}

describe("EResourceImpl load and save", () => {
    test("saveToString options", () => {
        let encoderOptions: Map<string, any> | undefined = undefined
        const codec: ECodec = {
            newEncoder(_: EResource, options?: Map<string, any>): EEncoder {
                encoderOptions = options
                return { encode: () => Ok(new Uint8Array([104, 105])) } as unknown as EEncoder
            },
            newDecoder(): EDecoder | null {
                return null
            }
        }
        const r = newResource(codec)
        const options = new Map<string, any>([["key", "value"]])
        expect(r.saveToString(options)).toBe("hi")
        // the options, and the string a text whatever the encoding of the document
        expect(encoderOptions!.get("key")).toBe("value")
        expect(encoderOptions!.get(CODEC_TEXT_OPTION)).toBe(true)
        expect(options.has(CODEC_TEXT_OPTION)).toBe(false)
    })

    test("loadFromBuffer error resets loading", () => {
        const codec: ECodec = {
            newEncoder(): EEncoder | null {
                return null
            },
            newDecoder(): EDecoder {
                return {
                    decode: () => {
                        throw new Error("decode error")
                    }
                } as unknown as EDecoder
            }
        }
        const r = newResource(codec)
        expect(() => r.loadFromBuffer(new Uint8Array([1]))).toThrow("decode error")
        expect(r.isLoading()).toBeFalsy()
    })
})

// two resources without uri: the node of the first one references the node of the second one
function newLinkedResources(): { rs: EResourceSetImpl; next: EReference; r1: EResource; r2: EResource; b: EObject } {
    const { rs, node, next } = newLinksResourceSet()
    const factory = node.getEPackage()!.getEFactoryInstance()!
    const r1 = rs.createResource(null!)
    const r2 = rs.createResource(null!)
    const a = factory.create(node)
    const b = factory.create(node)
    r1.eContents().add(a)
    r2.eContents().add(b)
    a.eSet(next, b)
    return { rs, next, r1, r2, b }
}

describe("a resource without uri", () => {
    test("loads and saves nothing", async () => {
        const rs = new EResourceSetImpl()
        const r = rs.createResource(null!)
        await r.load()
        r.loadSync()
        expect(r.isLoaded()).toBeFalsy()
        await r.save()
        r.saveSync()
        expect(r.getErrors().isEmpty()).toBeTruthy()
    })

    test("gives its objects a uri of their fragment", () => {
        const { r2, b } = newLinkedResources()
        const uri = EcoreUtils.getURI(b)
        expect(uri.toString()).toBe("#" + r2.getURIFragment(b))
    })

    test("is referenced by a fragment in xml", () => {
        const { r1, r2, b } = newLinkedResources()
        const r = new XMLEncoder(r1).encode(r1)
        expect(r.isOk()).toBeTruthy()
        const xml = new TextDecoder().decode(r.unwrap())
        expect(xml).toContain(`<next href="#${r2.getURIFragment(b)}"/>`)
    })

    test("decodes a binary document whose uris are relative to it", () => {
        const { rs, node } = newLinksResourceSet()
        // the encoder writes the uri of its own resource as "": the package here (id, ns uri, uri id,
        // uri, fragment), then the class (id, name) and the end of the features of the object
        const e = new Encoder()
        e.encodeBinary(Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10]))
        e.encodeNumber(0)
        for (const value of [1, 0, 0, "http://links", 0, "", "//", 0, "Node", 0]) {
            e.encode(value)
        }
        const r = rs.createResource(null!)
        const result = new BinaryDecoder(r).decode(e.bytes())
        expect(result.isOk()).toBeTruthy()
        expect(r.eContents().size()).toBe(1)
        expect(r.eContents().get(0).eClass()).toBe(node)
    })
})

describe("saveSync", () => {
    test("writes nothing when the encoding fails, and reports its error", () => {
        const codec: ECodec = {
            newEncoder(): EEncoder {
                return { encode: () => Err(new Error("encode error")) } as unknown as EEncoder
            },
            newDecoder(): EDecoder | null {
                return null
            }
        }
        const writeSync = vi.fn()
        const rs = new EResourceSetImpl()
        rs.setCodecRegistry({ getCodec: () => codec } as unknown as ECodecRegistry)
        rs.setURIConverter({ writeSync, normalize: (uri: URI) => uri } as unknown as EURIConverter)
        const r = rs.createResource(new URI("test.t"))
        r.saveSync()
        expect(writeSync).not.toHaveBeenCalled()
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).message).toBe("encode error")
    })

    test("reports the error of the xml encoder once", () => {
        const { r1 } = newLinkedResources()
        const writeSync = vi.fn()
        r1.eResourceSet()!.setURIConverter({ writeSync, normalize: (uri: URI) => uri } as unknown as EURIConverter)
        r1.setURI(new URI("test.xml"))
        // the xml encoder adds its error to the errors of the resource itself
        r1.saveSync(new Map<string, any>([[XMLOptions.ENCODING, "EBCDIC"]]))
        expect(writeSync).not.toHaveBeenCalled()
        expect(r1.getErrors().size()).toBe(1)
        expect(r1.getErrors().get(0).message).toContain("EBCDIC")
    })
})

describe("ecore go parity", () => {
    test("resource without uri", () => {
        const r = new EResourceImpl()
        expect(() => r.saveToString()).not.toThrow(TypeError)
    })

    test("resource fragments", () => {
        const r = new EResourceImpl()
        r.setURI(new URI("file:///a.xml"))
        const pk = getEcoreFactory().createEPackage()
        r.eContents().add(pk)
        expect(r.getEObject("?")).toBeNull()
        expect(r.getEObject("/abc")).toBeNull()
        expect(r.getEObject("/0abc")).toBeNull()
    })

    test("fragment id with a query", () => {
        const r = new EResourceImpl()
        r.setURI(new URI("file:///a.xml"))
        const ePackage = getEcoreFactory().createEPackage()
        r.eContents().add(ePackage)
        r.setObjectIDManager(new IncrementalIDManager())
        r.getObjectIDManager()!.setID(ePackage, 3)
        expect(r.getEObject("3?q?")).toBe(ePackage)
        expect(r.getEObject("3??")).toBe(ePackage)
        expect(r.getEObject("/0")).toBe(ePackage)
    })
})

// a failed load: the errors of the document are in the errors of the resource, in every load, which
// succeeds; a stream that cannot be read throws. The resource is loaded and notifies it either way
// (soft.ts audit B07)
describe("load errors", () => {
    const malformed = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="p">
  <eClassifiers xsi:type="ecore:EClass" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="A">
</ecore:EPackage>
`

    class FeatureIDs extends AbstractEAdapter {
        ids: number[] = []
        notifyChanged(notification: ENotification): void {
            this.ids.push(notification.getFeatureID())
        }
    }

    function newObservedResource(uri: string): { r: EResource; adapter: FeatureIDs } {
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(getEcorePackage())
        const r = rs.createResource(new URI(uri))
        const adapter = new FeatureIDs()
        r.eAdapters().add(adapter)
        return { r, adapter }
    }

    function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
        return new ReadableStream({
            start(controller) {
                chunks.forEach((c) => controller.enqueue(c))
                controller.close()
            }
        })
    }

    test("a malformed document loaded from a string", () => {
        const { r, adapter } = newObservedResource("file:///m.ecore")
        r.loadFromString(malformed)
        expect(r.isLoaded()).toBe(true)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(adapter.ids).toContain(EResourceConstants.RESOURCE__IS_LOADED)
    })

    test("a malformed document loaded from a stream", async () => {
        const { r, adapter } = newObservedResource("file:///m.ecore")
        await expect(r.loadFromStream(streamOf(new TextEncoder().encode(malformed)))).resolves.toBeUndefined()
        expect(r.isLoaded()).toBe(true)
        expect(r.isLoading()).toBe(false)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(r.getErrors().get(0)).toBeInstanceOf(Error)
        expect(adapter.ids).toContain(EResourceConstants.RESOURCE__IS_LOADED)
    })

    test("a malformed binary document loaded from a stream", async () => {
        const { r, adapter } = newObservedResource("file:///m.bin")
        await expect(r.loadFromStream(streamOf(Uint8Array.from([1, 2, 3])))).resolves.toBeUndefined()
        expect(r.isLoaded()).toBe(true)
        expect(r.getErrors().size()).toBe(1)
        expect(adapter.ids).toContain(EResourceConstants.RESOURCE__IS_LOADED)

        // the same in a load from a buffer
        const sync = newObservedResource("file:///m.bin")
        sync.r.loadFromBuffer(Uint8Array.from([1, 2, 3]))
        expect(sync.r.getErrors().size()).toBe(1)
        expect(sync.r.getErrors().get(0).message).toBe(r.getErrors().get(0).message)
    })

    test("a stream that cannot be read", async () => {
        const { r, adapter } = newObservedResource("file:///m.ecore")
        const failing = new ReadableStream<Uint8Array>({
            pull(controller) {
                controller.error(new Error("disk failure"))
            }
        })
        await expect(r.loadFromStream(failing)).rejects.toThrow("disk failure")
        expect(r.isLoaded()).toBe(true)
        expect(r.isLoading()).toBe(false)
        expect(r.getErrors().get(0).message).toBe("disk failure")
        expect(adapter.ids).toContain(EResourceConstants.RESOURCE__IS_LOADED)
    })

    test("a malformed document demanded from its resource set", async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ecore-b07-"))
        try {
            const file = path.join(dir, "m.ecore")
            fs.writeFileSync(file, malformed)
            const uri = createFileURI(file)!
            const sync = new EResourceSetImpl().getResource(uri, true)!
            const async = (await new EResourceSetImpl().getResourceAsync(uri, true))!
            for (const r of [sync, async]) {
                expect(r.isLoaded()).toBe(true)
                expect(r.getErrors().size()).toBeGreaterThan(0)
            }
            expect(async.getErrors().get(0).message).toBe(sync.getErrors().get(0).message)
        } finally {
            fs.rmSync(dir, { recursive: true, force: true })
        }
    })
})
