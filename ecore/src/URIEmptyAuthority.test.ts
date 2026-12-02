// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EcoreUtils, EResourceSetImpl, getEcoreFactory, URI } from "./internal.js"
import { XMLEncoder } from "./XMLEncoder.js"

// a resource set of the links package: a Node with a next Node, a resource for each of the uris
// and a node in each, the first one referencing the second one
function newLinkedResources(uri1: string, uri2: string) {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("links")
    ePackage.setNsPrefix("links")
    ePackage.setNsURI("http://links")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const next = f.createEReference()
    next.setName("next")
    next.setEType(node)
    node.getEStructuralFeatures().add(next)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    const r1 = rs.createResource(new URI(uri1))
    const r2 = rs.createResource(new URI(uri2))
    const a = ePackage.getEFactoryInstance().create(node)
    const b = ePackage.getEFactoryInstance().create(node)
    r1.eContents().add(a)
    r2.eContents().add(b)
    a.eSet(next, b)
    return { rs, r1, r2, b }
}

describe("a uri of an empty authority", () => {
    test("keeps it with a new fragment", () => {
        expect(new URI("file:///C:/b/two.xml").withFragment("/0").toString()).toBe("file:///C:/b/two.xml#/0")
        expect(new URI("http://host/a.xml#x").withFragment("y").toString()).toBe("http://host/a.xml#y")
        expect(new URI("a.xml").withFragment("").toString()).toBe("a.xml")
    })

    test("is the uri of its objects, which the resource set finds", () => {
        const { rs, b } = newLinkedResources("file:///C:/a/one.xml", "file:///C:/b/two.xml")
        const uri = EcoreUtils.getURI(b)
        expect(uri.toString()).toBe("file:///C:/b/two.xml#/")
        expect(rs.getEObject(uri, false)).toBe(b)
    })

    test("is the uri of the hrefs to its objects", () => {
        // a resource of another directory and another scheme: the href is not relativized
        const { r1 } = newLinkedResources("http://host/one.xml", "file:///C:/b/two.xml")
        const xml = new TextDecoder().decode(new XMLEncoder(r1).encode(r1).unwrap())
        expect(xml).toContain(`<next href="file:///C:/b/two.xml#/"/>`)
    })
})
