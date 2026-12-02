// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EList, EObject, EObjectList, EReference, EResourceSetImpl, ETreeIterator, getEcoreFactory, URI } from "./internal.js"

// a Node has many children, one child and one other child, all containments
function newNodeClass(): { node: EClass; children: EReference; child: EReference; other: EReference } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("tree")
    ePackage.setNsURI("http://tree")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const newContainment = (name: string, many: boolean) => {
        const r = f.createEReference()
        r.setName(name)
        r.setEType(node)
        r.setContainment(true)
        r.setUpperBound(many ? -1 : 1)
        node.getEStructuralFeatures().add(r)
        return r
    }
    const children = newContainment("children", true)
    const child = newContainment("child", false)
    const other = newContainment("other", false)
    return { node, children, child, other }
}

// a tree of depth levels below root: each node has 1 to 3 children, a child or not, another child or not
function newTree(levels: number): EObject {
    const { node, children, child, other } = newNodeClass()
    const factory = node.getEPackage()!.getEFactoryInstance()
    let seed = 7
    const random = (n: number) => {
        // xorshift32
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        return (seed >>> 0) % n
    }
    const build = (level: number): EObject => {
        const o = factory.create(node)
        if (level > 0) {
            const l = o.eGet(children) as EList<EObject>
            for (let i = 1 + random(3); i > 0; i--) l.add(build(level - 1))
            if (random(2)) o.eSet(child, build(level - 1))
            if (random(2)) o.eSet(other, build(level - 1))
        }
        return o
    }
    return build(levels)
}

// the walk of the contents views, as eAllContents did
function treeWalk(root: any, resolve: boolean): EObject[] {
    return [
        ...new ETreeIterator<any, EObject>(root, false, (o: any): Iterator<EObject> => {
            let contents: EList<EObject> = o.eContents()
            if (!resolve) contents = (contents as EObjectList<EObject>).getUnResolvedList()
            return contents[Symbol.iterator]()
        })
    ]
}

describe("EAllContentsIterator", () => {
    test("walks the contents of an object as its contents views", () => {
        const root = newTree(6)
        const walked = [...root.eAllContents()]
        expect(walked.length).toBeGreaterThan(100)
        expect(walked).toEqual(treeWalk(root, true))
    })

    test("walks the roots of a resource and their contents as its contents views", () => {
        const rs = new EResourceSetImpl()
        const r = rs.createResource(new URI("tree.xml"))
        r.eContents().add(newTree(4))
        r.eContents().add(newTree(3))
        r.eContents().add(newTree(0))
        const walked = [...r.eAllContents()]
        expect(walked[0]).toBe(r.eContents().get(0))
        expect(walked).toEqual(treeWalk(r, true))
    })

    test("walks nothing in an object without contents", () => {
        expect([...newTree(0).eAllContents()]).toEqual([])
    })
})
