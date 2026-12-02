// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EList, EResourceSetImpl, getEcoreFactory, getEcorePackage, URI } from "./internal.js"
import { XMLDecoder } from "./XMLDecoder.js"
import { XMLEncoder } from "./XMLEncoder.js"

// a Node with the unsettable strings opt (of a default value) and num (without), and a list of strings strs
function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("nil")
    ePackage.setNsPrefix("nil")
    ePackage.setNsURI("http://nil")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const newAttribute = (name: string, type = getEcorePackage().getEString()) => {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(type)
        node.getEStructuralFeatures().add(a)
        return a
    }
    const opt = newAttribute("opt")
    opt.setUnsettable(true)
    opt.setDefaultValueLiteral("default")
    const num = newAttribute("num")
    num.setUnsettable(true)
    const strs = newAttribute("strs")
    strs.setUpperBound(-1)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    return { rs, node, opt, num, strs }
}

describe("an xml value set to nil", () => {
    test("is the only one to need the xsi namespace", () => {
        const { rs, node, opt } = newModel()
        const r = rs.createResource(new URI("nil.xml"))
        const o = node.getEPackage()!.getEFactoryInstance().create(node)
        o.eSet(opt, null)
        r.eContents().add(o)
        const xml = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        const r2 = rs.createResource(new URI("nil2.xml"))
        new XMLDecoder(r2).decode(new TextEncoder().encode(xml))
        expect(r2.getErrors().isEmpty()).toBeTruthy()
        expect(r2.eContents().get(0).eIsSet(opt)).toBeTruthy()
    })

    test("is saved with the xsi namespace and loaded back as null", () => {
        const { rs, node, opt, num, strs } = newModel()
        const r = rs.createResource(new URI("nil.xml"))
        const o = node.getEPackage()!.getEFactoryInstance().create(node)
        o.eSet(opt, null)
        o.eSet(num, null)
        const l = o.eGet(strs) as EList<string | null>
        l.add("a")
        l.add(null)
        r.eContents().add(o)

        const xml = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        expect(xml).toContain(`xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`)
        expect(xml).toContain(`<opt xsi:nil="true"/>`)

        const r2 = rs.createResource(new URI("nil2.xml"))
        new XMLDecoder(r2).decode(new TextEncoder().encode(xml))
        expect(r2.getErrors().isEmpty()).toBeTruthy()
        const o2 = r2.eContents().get(0)
        expect(o2.eIsSet(opt)).toBeTruthy()
        expect(o2.eGet(opt)).toBeNull()
        expect(o2.eIsSet(num)).toBeTruthy()
        expect(o2.eGet(num)).toBeNull()
        expect((o2.eGet(strs) as EList<string | null>).toArray()).toEqual(["a", null])
    })
})
