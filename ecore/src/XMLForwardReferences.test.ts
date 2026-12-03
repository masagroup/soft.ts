// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { BasicEList, EList, EObject, EResourceSetImpl, getEcoreFactory, getEcorePackage, URI } from "./internal.js"
import { XMLDecoder } from "./XMLDecoder.js"

// a Node with an id, contained children and references refs to other nodes
function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("p")
    ePackage.setNsPrefix("p")
    ePackage.setNsURI("http://p")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const id = f.createEAttribute()
    id.setName("id")
    id.setEType(getEcorePackage().getEString())
    id.setID(true)
    node.getEStructuralFeatures().add(id)
    const newReference = (name: string, containment: boolean) => {
        const r = f.createEReference()
        r.setName(name)
        r.setEType(node)
        r.setContainment(containment)
        r.setUpperBound(-1)
        node.getEStructuralFeatures().add(r)
        return r
    }
    newReference("children", true)
    const refs = newReference("refs", false)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    return { rs, id, refs }
}

describe("references of a many-valued reference", () => {
    test("keep their order when some are forward references", () => {
        const { rs, id, refs } = newModel()
        // b is decoded before the references, c and d after them
        const xml =
            `<?xml version="1.0" encoding="UTF-8"?>` +
            `<p:Node xmlns:p="http://p" id="root">` +
            `<children id="b"/><children id="a" refs="c b d"/><children id="c"/><children id="d"/>` +
            `</p:Node>`
        const r = rs.createResource(new URI("refs.xml"))
        new XMLDecoder(r).decode(new TextEncoder().encode(xml))
        expect(r.getErrors().isEmpty()).toBeTruthy()
        const a = r.getEObject("a")!
        const ids = (a.eGet(refs) as EList<EObject>).toArray().map((o) => o.eGet(id))
        expect(ids).toEqual(["c", "b", "d"])
    })
})

describe("insertUnique", () => {
    test("inserts without a scan for a duplicate", () => {
        const l = new BasicEList<number>([1, 2], true)
        l.insertUnique(1, 3)
        expect(l.toArray()).toEqual([1, 3, 2])
        l.insertUnique(3, 4)
        expect(l.toArray()).toEqual([1, 3, 2, 4])
        expect(() => l.insertUnique(6, 5)).toThrow(RangeError)
    })
})
