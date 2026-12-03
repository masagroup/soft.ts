// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EcoreUtils, EList, EObject, EReference, EResourceImpl, getEcoreFactory, UNBOUNDED_MULTIPLICITY } from "./internal.js"

// a dynamic class Node with a containment children and its container parent
function newNodeClass(): { eClass: EClass; children: EReference; parent: EReference } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("p")
    ePackage.setNsURI("http://p")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("Node")
    ePackage.getEClassifiers().add(eClass)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(eClass)
    children.setContainment(true)
    children.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const parent = f.createEReference()
    parent.setName("parent")
    parent.setEType(eClass)
    children.setEOpposite(parent)
    parent.setEOpposite(children)
    eClass.getEStructuralFeatures().add(children)
    eClass.getEStructuralFeatures().add(parent)
    return { eClass, children, parent }
}

describe("recursive containment", () => {
    const { eClass, children, parent } = newNodeClass()
    const newNode = () => eClass.getEPackage()!.getEFactoryInstance()!.create(eClass)

    test("container set to the object itself", () => {
        const a = newNode()
        expect(() => a.eSet(parent, a)).toThrow("Recursive containment not allowed")
        expect(a.eContainer()).toBeNull()
        expect(a.eResource()).toBeNull()
    })

    test("container set to a content", () => {
        const a = newNode()
        const b = newNode()
        const c = newNode()
        b.eSet(parent, a)
        c.eSet(parent, b)
        expect(() => a.eSet(parent, c)).toThrow("Recursive containment not allowed")
        expect(a.eContainer()).toBeNull()
        expect(c.eContainer()).toBe(b)
        expect([...a.eAllContents()]).toEqual([b, c])
    })

    test("isAncestor of null", () => {
        expect(EcoreUtils.isAncestor(newNode(), null)).toBe(false)
    })

    test("isAncestor ends on an existing cycle", () => {
        // isAncestor only reads eContainer(): stubs make the cycles without the rest of the model
        const stub = (): { eContainer: () => EObject | null; container: EObject | null } => {
            const o = { container: null as EObject | null, eContainer: () => o.container }
            return o
        }
        const asEObject = (o: object) => o as unknown as EObject
        const other = asEObject(stub())
        // a contains itself
        const a = stub()
        a.container = asEObject(a)
        expect(EcoreUtils.isAncestor(other, asEObject(a))).toBe(false)
        // d and e contain each other, c is in d: the cycle does not go through c
        const c = stub()
        const d = stub()
        const e = stub()
        d.container = asEObject(e)
        e.container = asEObject(d)
        c.container = asEObject(d)
        expect(EcoreUtils.isAncestor(other, asEObject(c))).toBe(false)
        expect(EcoreUtils.isAncestor(asEObject(e), asEObject(c))).toBe(true)
    })

    // a containment cycle built through the containment lists, which EMF does not refuse either:
    // eResource ends, as EMF's eInternalResource
    test("eResource ends on a cycle", () => {
        // a contains itself
        const a = newNode()
        ;(a.eGet(children) as EList<EObject>).add(a)
        expect(a.eResource()).toBeNull()
        // b and c contain each other, d is in c: the cycle does not go through d
        const b = newNode()
        const c = newNode()
        const d = newNode()
        ;(b.eGet(children) as EList<EObject>).add(c)
        ;(c.eGet(children) as EList<EObject>).add(b)
        ;(c.eGet(children) as EList<EObject>).add(d)
        expect(b.eResource()).toBeNull()
        expect(c.eResource()).toBeNull()
        expect(d.eResource()).toBeNull()
    })

    // a resource is found through the containers, as before
    test("eResource through the containers", () => {
        const r = new EResourceImpl()
        const a = newNode()
        const b = newNode()
        const c = newNode()
        r.eContents().add(a)
        ;(a.eGet(children) as EList<EObject>).add(b)
        ;(b.eGet(children) as EList<EObject>).add(c)
        expect(c.eResource()).toBe(r)
    })

    test("container set to another branch", () => {
        const root = newNode()
        const a = newNode()
        const b = newNode()
        a.eSet(parent, root)
        b.eSet(parent, root)
        b.eSet(parent, a)
        expect(b.eContainer()).toBe(a)
        expect((root.eGet(children) as EList<EObject>).toArray()).toEqual([a])
    })
})
