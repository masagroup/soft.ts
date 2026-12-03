// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test, vi } from "vitest"
import {
    EClass,
    EList,
    EObject,
    EObjectInternal,
    EPackage,
    EReference,
    EResourceSetImpl,
    getEcoreFactory,
    ImmutableEList,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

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
