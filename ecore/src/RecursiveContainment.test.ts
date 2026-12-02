// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EList, EObject, EReference, getEcoreFactory, UNBOUNDED_MULTIPLICITY } from "./internal.js"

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
