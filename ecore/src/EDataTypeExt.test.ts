// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { getEcoreFactory, getEcorePackage } from "./internal.js"

function dataType(instanceTypeName: string) {
    const eDataType = getEcoreFactory().createEDataType()
    eDataType.setInstanceTypeName(instanceTypeName)
    return eDataType
}

describe("EDataTypeExt", () => {
    test("default value is the zero value of a primitive instance type, as EMF", () => {
        for (const name of [
            "number",
            "int",
            "int32",
            "double",
            "float",
            "short",
            "int8",
            "byte",
            "char",
            "uint",
            "uint32",
            "uint16",
            "uint8",
            "rune"
        ]) {
            expect(dataType(name).getDefaultValue(), name).toBe(0)
        }
        for (const name of ["int64", "long", "uint64", "bigint"]) {
            expect(dataType(name).getDefaultValue(), name).toBe(0n)
        }
        for (const name of ["boolean", "bool"]) {
            expect(dataType(name).getDefaultValue(), name).toBe(false)
        }
        // a string or a Java wrapper has no default value
        for (const name of ["string", "java.lang.String", "java.lang.Integer", "java.lang.Boolean", "java.math.BigInteger"]) {
            expect(dataType(name).getDefaultValue(), name).toBeNull()
        }
        for (const name of ["Date", "Uint8Array", "any", ""]) {
            expect(dataType(name).getDefaultValue(), name).toBeNull()
        }
        expect(getEcorePackage().getEString().getDefaultValue()).toBeNull()
    })

    test("default value of the instance type of the GenTS annotation", () => {
        const eDataType = dataType("java.lang.Object")
        const eAnnotation = getEcoreFactory().createEAnnotation()
        eAnnotation.setSource("http://net.masagroup/soft/2020/GenTS")
        eAnnotation.getDetails().put("instanceTypeName", "boolean")
        eDataType.getEAnnotations().add(eAnnotation)
        expect(eDataType.getDefaultValue()).toBe(false)
    })

    test("a default value set wins over the zero value", () => {
        const eDataType = dataType("int") as any
        eDataType.setDefaultValue(3)
        expect(eDataType.getDefaultValue()).toBe(3)
        eDataType.setDefaultValue(null)
        expect(eDataType.getDefaultValue()).toBeNull()
    })

    test("a dynamic attribute set to the zero value is not set", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("m")
        p.setNsURI("http://m")
        const myInt = dataType("int")
        myInt.setName("MyInt")
        const myBool = dataType("boolean")
        myBool.setName("MyBool")
        p.getEClassifiers().add(myInt)
        p.getEClassifiers().add(myBool)
        const root = f.createEClass()
        root.setName("Root")
        p.getEClassifiers().add(root)
        const attribute = (name: string, eType: any) => {
            const a = f.createEAttribute()
            a.setName(name)
            a.setEType(eType)
            root.getEStructuralFeatures().add(a)
            return a
        }
        const count = attribute("count", myInt)
        const flag = attribute("flag", myBool)
        const label = attribute("label", getEcorePackage().getEString())
        expect(count.getDefaultValue()).toBe(0)

        const o = p.getEFactoryInstance().create(root)
        expect(o.eGet(count)).toBe(0)
        expect(o.eGet(flag)).toBe(false)
        expect(o.eGet(label)).toBeNull()
        o.eSet(count, 0)
        o.eSet(flag, false)
        expect(o.eIsSet(count)).toBe(false)
        expect(o.eIsSet(flag)).toBe(false)
        o.eSet(count, 2)
        expect(o.eIsSet(count)).toBe(true)
        // null set to an attribute of a primitive type gives its default value
        o.eSet(count, null)
        expect(o.eIsSet(count)).toBe(false)
        expect(o.eGet(count)).toBe(0)
    })
})
