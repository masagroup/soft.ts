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
        child.eAdapters().add(
            new (class extends AbstractEAdapter {
                notifyChanged(): void {}
            })()
        )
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

        r.eContents().add(root)
        expect(r.eContents().size()).toBe(1)
        expect(root.eResource()).toBe(r)
    })
})
