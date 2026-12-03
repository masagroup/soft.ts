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
