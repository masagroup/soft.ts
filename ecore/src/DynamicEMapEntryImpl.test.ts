// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import {
    DynamicEMapEntryImpl,
    EMap,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    isEMap,
    isMapEntry,
    isMapType,
    URI
} from "./internal.js"
import { XMLDecoder } from "./XMLDecoder.js"
import { XMLEncoder } from "./XMLEncoder.js"

// a Root with the containment props of Entry, a dynamic EMF map entry class (key: EString, value: EInt)
function newModel(instanceTypeName: string = "java.util.Map$Entry", withValue: boolean = true) {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("m")
    ePackage.setNsPrefix("m")
    ePackage.setNsURI("http://m")
    ePackage.setEFactoryInstance(f.createEFactory())
    const entry = f.createEClass()
    entry.setName("Entry")
    entry.setInstanceTypeName(instanceTypeName)
    const newAttribute = (name: string, eType: any) => {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(eType)
        entry.getEStructuralFeatures().add(a)
    }
    newAttribute("key", getEcorePackage().getEString())
    if (withValue) newAttribute("value", getEcorePackage().getEInt())
    const root = f.createEClass()
    root.setName("Root")
    const props = f.createEReference()
    props.setName("props")
    props.setEType(entry)
    props.setContainment(true)
    props.setUpperBound(-1)
    root.getEStructuralFeatures().add(props)
    ePackage.getEClassifiers().add(entry)
    ePackage.getEClassifiers().add(root)
    return { ePackage, entry, root, props }
}

describe("DynamicEMapEntryImpl", () => {
    test("EMF map entry classes", () => {
        for (const name of ["java.util.Map$Entry", "java.util.Map.Entry", "@masagroup/ecore/EMapEntry"]) {
            expect(isMapEntry(newModel(name).entry), name).toBe(true)
        }
        expect(isMapEntry(newModel("java.lang.Object").entry)).toBe(false)
        expect(isMapEntry(newModel("java.util.Map$Entry", false).entry)).toBe(false)
        expect(isMapEntry(getEcorePackage().getEStringToStringMapEntry())).toBe(true)
        expect(isMapType(getEcorePackage().getEAnnotation_Details())).toBe(true)
    })

    test("the factory creates a map entry", () => {
        const { ePackage, entry } = newModel()
        const e = ePackage.getEFactoryInstance().create(entry) as DynamicEMapEntryImpl<string, number>
        expect(e).toBeInstanceOf(DynamicEMapEntryImpl)
        e.setKey("a")
        e.setValue(1)
        expect(e.getKey()).toBe("a")
        expect(e.getValue()).toBe(1)
        expect(e.eGet(entry.getEStructuralFeatureFromName("key")!)).toBe("a")
    })

    test("a feature of a map entry class is a map, saved and loaded back", () => {
        const { ePackage, root, props } = newModel()
        expect(isMapType(props)).toBe(true)
        const o = ePackage.getEFactoryInstance().create(root)
        const m = o.eGet(props)
        expect(isEMap(m)).toBe(true)
        const map = m as EMap<string, number>
        map.put("a", 1)
        map.put("b", 2)
        map.put("a", 3)
        expect(map.size()).toBe(2)
        expect(map.getValue("a")).toBe(3)

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const r = rs.createResource(new URI("m.xml"))
        r.eContents().add(o)
        const xml = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        const r2 = rs.createResource(new URI("m2.xml"))
        new XMLDecoder(r2).decode(new TextEncoder().encode(xml))
        expect(r2.getErrors().isEmpty()).toBe(true)
        const loaded = r2.eContents().get(0).eGet(props) as EMap<string, number>
        expect(isEMap(loaded)).toBe(true)
        expect(loaded.toMap()).toEqual(
            new Map([
                ["a", 3],
                ["b", 2]
            ])
        )
    })
})
