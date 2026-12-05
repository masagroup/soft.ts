// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// regressions of the ecore fixes of soft.go #209
import { describe, expect, test } from "vitest"
import { getEcoreFactory, getEcorePackage } from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

describe("ecore go parity", () => {
    test("invalid default literal (enum) gives the data type default", () => {
        const { f, p, c } = model()
        const e = f.createEEnum()
        e.setName("E")
        const l = f.createEEnumLiteral()
        l.setName("a")
        l.setLiteral("a")
        l.setValue(0)
        e.getELiterals().add(l)
        p.getEClassifiers().add(e)
        const a = f.createEAttribute()
        a.setName("ee")
        a.setEType(e)
        a.setDefaultValueLiteral("zz")
        c.getEStructuralFeatures().add(a)
        const o = p.getEFactoryInstance().create(c)
        expect(() => o.eGet(a)).not.toThrow()
    })

    test("invalid int default literal gives the data type default", () => {
        const { f, p, c } = model()
        const dt = f.createEDataType()
        dt.setName("I")
        dt.setInstanceTypeName("int")
        p.getEClassifiers().add(dt)
        const a = f.createEAttribute()
        a.setName("i")
        a.setEType(dt)
        a.setDefaultValueLiteral("1.5")
        c.getEStructuralFeatures().add(a)
        expect(a.getDefaultValue()).toBe(dt.getDefaultValue())
        a.setDefaultValueLiteral("7")
        expect(a.getDefaultValue()).toBe(7)
    })
})

// the default value follows the type of the feature: it was kept from the first type (soft.ts audit D11)
describe("EStructuralFeature default value and type", () => {
    test("a new type creates the default value again", () => {
        const ecore = getEcorePackage()
        const a = getEcoreFactory().createEAttribute()
        a.setName("a")
        a.setDefaultValueLiteral("1")
        a.setEType(ecore.getEInt())
        expect(a.getDefaultValue()).toBe(1)
        a.setEType(ecore.getEString())
        expect(a.getDefaultValue()).toBe("1")
        a.setEType(ecore.getEInt())
        expect(a.getDefaultValue()).toBe(1)
    })
})

describe("EStructuralFeature setDefaultValue", () => {
    // setDefaultValue called the generated setter, which throws: it now sets the literal, as soft.go
    // and EMF (soft.ts audit D02)
    const newAttribute = () => {
        const a = getEcoreFactory().createEAttribute()
        a.setName("a")
        a.setEType(getEcorePackage().getEInt())
        return a
    }

    test("sets the literal", () => {
        const a = newAttribute()
        a.setDefaultValue(42)
        expect(a.getDefaultValueLiteral()).toBe("42")
        expect(a.getDefaultValue()).toBe(42)
        a.setDefaultValue(7)
        expect(a.getDefaultValue()).toBe(7)
    })

    test("reflectively", () => {
        const a = newAttribute()
        a.eSet(getEcorePackage().getEStructuralFeature_DefaultValue(), 3)
        expect(a.getDefaultValueLiteral()).toBe("3")
        expect(a.eGet(getEcorePackage().getEStructuralFeature_DefaultValue())).toBe(3)
    })

    test("null clears the literal", () => {
        const a = newAttribute()
        a.setDefaultValue(42)
        a.setDefaultValue(null)
        expect(a.getDefaultValueLiteral()).toBe("")
        expect(a.getDefaultValue()).toBe(0)
    })

    test("a data type without package", () => {
        const a = getEcoreFactory().createEAttribute()
        const t = getEcoreFactory().createEDataType()
        t.setName("T")
        a.setEType(t)
        expect(() => a.setDefaultValue(1)).toThrow("the data type 'T' has no package")
    })
})
