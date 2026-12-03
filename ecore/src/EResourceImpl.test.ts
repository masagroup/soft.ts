import { instance, mock, verify, when } from "ts-mockito"
import { describe, expect, test } from "vitest"
import {
    AbstractEAdapter,
    DynamicEObjectImpl,
    EList,
    EObject,
    EObjectInternal,
    EResourceImpl,
    EResourceListener,
    EResourceSetImpl,
    EURIConverterImpl,
    EURIHandler,
    getEcoreFactory,
    getEcorePackage,
    isEResource,
    URI
} from "./internal.js"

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
