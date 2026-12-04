// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { instance, mock, verify, when } from "ts-mockito"
import { describe, expect, test, vi } from "vitest"
import {
    BasicEObjectList,
    EClass,
    EList,
    EObject,
    EObjectInternal,
    EObjectList,
    EPackage,
    EReference,
    EResourceSetImpl,
    EStructuralFeature,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    isEObjectList,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

describe("BasicEObjectList", () => {
    test("constructor", () => {
        {
            const l = new BasicEObjectList(null!, 1, 2, false, false, false, false, false)
            expect(l.getNotifier()).toBe(null)
            expect(l.getFeatureID()).toBe(1)
            expect(l.getFeature()).toBe(null)
        }
        {
            // mocks
            const mockOwner = mock<EObjectInternal>()
            const owner = instance(mockOwner)

            const mockFeature = mock<EStructuralFeature>()
            const feature = instance(mockFeature)

            const mockClass = mock<EClass>()
            const cls = instance(mockClass)

            const l = new BasicEObjectList(owner, 1, 2, false, false, false, false, false)
            expect(l.getNotifier()).toBe(owner)
            expect(l.getFeatureID()).toBe(1)

            when(mockOwner.eClass()).thenReturn(cls)
            when(mockClass.getEStructuralFeature(1)).thenReturn(feature)
            expect(l.getFeature()).toBe(feature)
        }
    })

    test("inverseNoOpposite", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)

        const mockObject = mock<EObjectInternal>()
        const object = instance(mockObject)

        const l = new BasicEObjectList(owner, 1, -1, false, true, false, false, false)

        when(mockOwner.eDeliver()).thenReturn(false)
        when(mockOwner.eInverseAdd(owner, -2, null, null)).thenReturn(null)
        expect(l.add(object)).toBeTruthy()

        when(mockOwner.eInverseRemove(owner, -2, null, null)).thenReturn(null)
        expect(l.remove(object)).toBeTruthy()
    })

    test("inverseOpposite", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)

        const mockObject = mock<EObjectInternal>()
        const object = instance(mockObject)

        const l = new BasicEObjectList(owner, 1, 2, false, true, true, false, false)

        when(mockOwner.eDeliver()).thenReturn(false)
        when(mockOwner.eInverseAdd(owner, 2, null, null)).thenReturn(null)
        expect(l.add(object)).toBeTruthy()

        when(mockOwner.eInverseRemove(owner, 2, null, null)).thenReturn(null)
        expect(l.remove(object)).toBeTruthy()
    })

    test("contains", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        {
            const l = new BasicEObjectList(owner, 1, 2, false, true, true, false, false)
            const mockObject = mock<EObjectInternal>()
            const object = instance(mockObject)
            l.add(object)
            expect(l.contains(object)).toBeTruthy()
            expect(l.contains(object)).toBeTruthy()
        }
        {
            const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
            const mockObject = mock<EObjectInternal>()
            const object = instance(mockObject)
            l.add(object)
            expect(l.contains(object)).toBeTruthy()

            const mockResolved = mock<EObjectInternal>()
            const resolved = instance(mockResolved)
            when(mockOwner.eResolveProxy(object)).thenReturn(resolved)
            when(mockObject.eIsProxy()).thenReturn(true)
            expect(l.contains(resolved)).toBeTruthy()

            verify(mockOwner.eResolveProxy(object)).once()
            verify(mockObject.eIsProxy()).once()
        }
    })

    test("get", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        // no proxy
        {
            const l = new BasicEObjectList(owner, 1, 2, false, false, false, false, false)
            const mockObject = mock<EObjectInternal>()
            const object = instance(mockObject)
            l.add(object)
            expect(l.get(0)).toBe(object)
        }
        // with proxy
        {
            const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
            const mockObject = mock<EObjectInternal>()
            const object = instance(mockObject)
            l.add(object)

            const mockResolved = mock<EObjectInternal>()
            const resolved = instance(mockResolved)
            when(mockOwner.eResolveProxy(object)).thenReturn(resolved)
            when(mockObject.eIsProxy()).thenReturn(true)
            expect(l.get(0)).toBe(resolved)

            verify(mockOwner.eResolveProxy(object)).once()
            verify(mockObject.eIsProxy()).once()
        }
        // with proxy and containment
        {
            const l = new BasicEObjectList(owner, 1, 2, true, false, false, true, false)
            const mockObject = mock<EObjectInternal>()
            const object = instance(mockObject)
            l.add(object)

            const mockResolved = mock<EObjectInternal>()
            const resolved = instance(mockResolved)
            when(mockOwner.eResolveProxy(object)).thenReturn(resolved)
            when(mockObject.eIsProxy()).thenReturn(true)
            expect(l.get(0)).toBe(resolved)

            verify(mockOwner.eResolveProxy(object)).once()
            verify(mockObject.eIsProxy()).once()
        }
    })

    test("unresolved", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        // no proxy
        {
            const l = new BasicEObjectList(owner, 1, 2, false, false, false, false, false)
            expect(l.getUnResolvedList()).toBe(l)
        }
        // with proxy
        {
            const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
            const u = l.getUnResolvedList()
            expect(u).not.toBe(l)
            const e = <EObjectList<EObject>>u
            expect(e).not.toBeNull()
        }
    })

    test("unresolvedGet", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
        const u = l.getUnResolvedList()
        const mockObject = mock<EObjectInternal>()
        const object = instance(mockObject)
        u.add(object)

        // check that in unresolved it is the same
        expect(u.get(0)).toBe(object)

        // check that in original list , there is a resolution
        const mockResolved = mock<EObjectInternal>()
        const resolved = instance(mockResolved)
        when(mockOwner.eResolveProxy(object)).thenReturn(resolved)
        when(mockObject.eIsProxy()).thenReturn(true)
        expect(l.get(0)).toBe(resolved)

        // check that now it is the resolved one in the unresolved list
        expect(u.get(0)).toBe(resolved)

        verify(mockOwner.eResolveProxy(object)).once()
        verify(mockObject.eIsProxy()).once()
    })

    test("unresolvedContains", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
        const u = l.getUnResolvedList()
        const mockObject = mock<EObjectInternal>()
        const object = instance(mockObject)
        u.add(object)

        expect(u.contains(object)).toBeTruthy()

        // check that in original list there is a resolution
        const mockResolved = mock<EObjectInternal>()
        const resolved = instance(mockResolved)
        when(mockOwner.eResolveProxy(object)).thenReturn(resolved)
        when(mockObject.eIsProxy()).thenReturn(true)
        expect(u.contains(resolved)).toBeFalsy()
        expect(l.contains(resolved)).toBeTruthy()
        // the scan of the list compares the resolution without replacing the proxy
        expect(u.contains(resolved)).toBeFalsy()

        verify(mockOwner.eResolveProxy(object)).once()
        verify(mockObject.eIsProxy()).once()
    })

    test("unresolvedSet", () => {
        // mocks
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)

        // add an object to unresolved
        const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
        const u = l.getUnResolvedList()
        const mockObject = mock<EObjectInternal>()
        const object = instance(mockObject)
        u.add(object)

        // set first index as another object & check that it has been replaced
        const mockObject1 = mock<EObjectInternal>()
        const object1 = instance(mockObject1)
        u.set(0, object1)
        expect(u.get(0)).toBe(object1)

        // check that invalid range is supported
        expect(() => u.set(1, object)).toThrow(RangeError)
    })

    test("toJSON", () => {
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)
        const l = new BasicEObjectList(owner, 1, 2, false, false, false, true, false)
        expect(l.toJSON()).toEqual({
            _featureID: 1,
            _inverseFeatureID: 2,
            _containment: false,
            _inverse: false,
            _opposite: false,
            _proxies: true,
            _unset: false
        })
    })

    test("toArray resolves proxies", () => {
        const factory = getEcoreFactory()
        const owner = factory.createEClass() as any
        const list = new BasicEObjectList<EObject>(owner, 0, -1, false, false, false, true, false)

        const proxy = factory.createEClass() as unknown as EObjectInternal
        proxy.eSetProxyURI(getEcorePackage().getEClass().eResource()?.getURI() || null)

        list.add(proxy)
        const arr = list.toArray()
        expect(arr.length).toBe(1)
        expect(arr[0]).toBeDefined()
    })

    // a scan of a list of proxies compares their resolutions without changing the list, as EMF
    // EcoreEList.indexOf: adding an object to a list of proxies does not resolve them
    test("a scan does not resolve the proxies", () => {
        const mockOwner = mock<EObjectInternal>()
        const owner = instance(mockOwner)
        when(mockOwner.eDeliver()).thenReturn(false)
        const l = new BasicEObjectList<EObject>(owner, 1, 2, false, false, false, true, false)
        const mockProxy = mock<EObjectInternal>()
        const proxy = instance(mockProxy)
        l.add(proxy)
        // the elements of the list, without resolution: the mocks are compared by identity
        const expectUnresolved = (expected: EObject[]) => {
            const actual = l.getUnResolvedList().toArray()
            expect(actual.length).toBe(expected.length)
            expected.forEach((e, i) => expect(actual[i]).toBe(e))
        }

        const resolved = instance(mock<EObjectInternal>())
        const other = instance(mock<EObjectInternal>())
        when(mockProxy.eIsProxy()).thenReturn(true)
        when(mockOwner.eResolveProxy(proxy)).thenReturn(resolved)
        l.add(other)
        expectUnresolved([proxy, other])

        expect(l.indexOf(resolved)).toBe(0)
        expect(l.contains(resolved)).toBeTruthy()
        expect(l.getUnResolvedList().get(0)).toBe(proxy)

        expect(l.removeAll(new ImmutableEList<EObject>([other]))).toBeTruthy()
        expectUnresolved([proxy])

        // the removal of the resolved object removes its proxy
        expect(l.remove(resolved)).toBeTruthy()
        expect(l.isEmpty()).toBeTruthy()

        // removeAll of the resolved object removes its proxy, and only it
        l.add(proxy)
        l.add(other)
        expect(l.removeAll(new ImmutableEList<EObject>([resolved]))).toBeTruthy()
        expectUnresolved([other])
    })

    test("isEObjectList on primitives", () => {
        const primitives = [42, "string", true, false, null, undefined, Symbol("sym"), 100n]
        for (const p of primitives) {
            expect(isEObjectList(p as any)).toBe(false)
        }
    })
})

// a dynamic model: an Owner holds Items in a containment without opposite (items), in a containment
// with an opposite (children / parent), and refers to Items in a reference with a single valued
// opposite (followers / followed) and in a reference without opposite (refs). All the references
// resolve proxies, the default.
interface ContainsModel {
    ePackage: EPackage
    ownerClass: EClass
    itemClass: EClass
    items: EReference
    children: EReference
    followers: EReference
    refs: EReference
}

function newContainsModel(): ContainsModel {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("contains")
    ePackage.setNsURI("http://contains")
    const itemClass = f.createEClass()
    itemClass.setName("Item")
    const ownerClass = f.createEClass()
    ownerClass.setName("Owner")
    const newReference = (eClass: EClass, name: string, eType: EClass, many: boolean, containment: boolean) => {
        const reference = f.createEReference()
        reference.setName(name)
        reference.setEType(eType)
        reference.setContainment(containment)
        if (many) reference.setUpperBound(UNBOUNDED_MULTIPLICITY)
        eClass.getEStructuralFeatures().add(reference)
        return reference
    }
    const items = newReference(ownerClass, "items", itemClass, true, true)
    const children = newReference(ownerClass, "children", itemClass, true, true)
    const parent = newReference(itemClass, "parent", ownerClass, false, false)
    children.setEOpposite(parent)
    parent.setEOpposite(children)
    const followers = newReference(ownerClass, "followers", itemClass, true, false)
    const followed = newReference(itemClass, "followed", ownerClass, false, false)
    followers.setEOpposite(followed)
    followed.setEOpposite(followers)
    const refs = newReference(ownerClass, "refs", itemClass, true, false)
    ePackage.getEClassifiers().add(itemClass)
    ePackage.getEClassifiers().add(ownerClass)
    ePackage.setEFactoryInstance(f.createEFactory())
    return { ePackage, ownerClass, itemClass, items, children, followers, refs }
}

function newObjects(eClass: EClass, n: number): EObject[] {
    const factory = eClass.getEPackage()!.getEFactoryInstance()
    return Array.from({ length: n }, () => factory.create(eClass))
}

describe("BasicEObjectList contains", () => {
    // add of a unique list checks the object is not there: a containment list or a list whose
    // opposite is single valued answers from the object, as EMF EcoreEList.contains, where the scan of
    // the list resolved each element (eIsProxy), n adds costing n^2/2 resolutions (soft.go audit B02)
    test.each(["items", "children", "followers"] as const)("addDoesNotScan %s", (name) => {
        const m = newContainsModel()
        const owner = newObjects(m.ownerClass, 1)[0]
        const n = 100
        const items = newObjects(m.itemClass, n)
        const eIsProxy = items.map((item) => vi.spyOn(item as EObjectInternal, "eIsProxy"))
        const list = owner.eGet(m[name]) as EList<EObject>
        for (const item of items) {
            expect(list.add(item)).toBe(true)
        }
        const calls = eIsProxy.reduce((sum, spy) => sum + spy.mock.calls.length, 0)
        // the scan made n * (n - 1) / 2 = 4950 calls
        expect(calls).toBeLessThanOrEqual(n)
        expect(list.size()).toBe(n)
    })

    test.each(["items", "children", "followers", "refs"] as const)("contains %s", (name) => {
        const m = newContainsModel()
        const [owner, other] = newObjects(m.ownerClass, 2)
        const list = owner.eGet(m[name]) as EList<EObject>
        const elements = newObjects(m.itemClass, 6)
        for (const element of elements) list.add(element)
        // in another list of the owner
        const sibling = newObjects(m.itemClass, 1)[0]
        for (const feature of [m.items, m.children, m.followers]) {
            if (feature != m[name]) (owner.eGet(feature) as EList<EObject>).add(sibling)
        }
        // in the list of another owner
        const foreign = newObjects(m.itemClass, 1)[0]
        ;(other.eGet(m[name]) as EList<EObject>).add(foreign)
        const free = newObjects(m.itemClass, 1)[0]

        for (const element of elements) {
            expect(list.contains(element)).toBe(true)
            expect(list.add(element)).toBe(false)
        }
        expect(list.contains(sibling)).toBe(false)
        expect(list.contains(foreign)).toBe(false)
        expect(list.contains(free)).toBe(false)
        expect(list.size()).toBe(6)
    })

    // an object directly in a resource may be the resolution of a proxy of a containment list: the
    // list is scanned, as EMF
    test("containsResolvedProxy", () => {
        const m = newContainsModel()
        const factory = m.ePackage.getEFactoryInstance()
        const rs = new EResourceSetImpl()
        const target = factory.create(m.itemClass)
        rs.createResource(new URI("target.xml")).eContents().add(target)
        const owner = factory.create(m.ownerClass)
        rs.createResource(new URI("source.xml")).eContents().add(owner)
        const list = owner.eGet(m.items) as EList<EObject>
        for (const element of newObjects(m.itemClass, 5)) list.add(element)
        const proxy = factory.create(m.itemClass) as EObjectInternal
        proxy.eSetProxyURI(new URI("target.xml#/0"))
        ;(owner.eGetResolve(m.items, false) as EList<EObject>).add(proxy)

        expect(list.contains(target)).toBe(true)
        expect(list.get(5)).toBe(target)
    })
    // a generated containment list with an opposite: the features of a class (eContainingClass)
    test("containsGenerated", () => {
        const f = getEcoreFactory()
        const [c, d] = [f.createEClass(), f.createEClass()]
        const features = Array.from({ length: 6 }, () => f.createEAttribute())
        c.getEStructuralFeatures().addAll(new ImmutableEList(features))
        const other = f.createEAttribute()
        d.getEStructuralFeatures().add(other)
        for (const feature of features) {
            expect(c.getEStructuralFeatures().contains(feature)).toBe(true)
            expect(c.getEStructuralFeatures().add(feature)).toBe(false)
        }
        expect(c.getEStructuralFeatures().contains(other)).toBe(false)
        expect(c.getEStructuralFeatures().size()).toBe(6)
    })
})
