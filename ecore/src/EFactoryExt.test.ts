// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EFactoryExt, getEcoreFactory } from "./internal.js"

describe("EFactoryExt", () => {
    test("createFromString and convertToString handles boolean, number, Date, Uint8Array", () => {
        const factory = new EFactoryExt()
        const pkg = getEcoreFactory().createEPackage()
        factory.setEPackage(pkg)

        const boolType = getEcoreFactory().createEDataType()
        boolType.setName("EBoolean")
        boolType.setInstanceTypeName("boolean")
        pkg.getEClassifiers().add(boolType)

        expect(factory.createFromString(boolType, "true")).toBe(true)
        expect(factory.createFromString(boolType, "false")).toBe(false)
        expect(factory.createFromString(boolType, "TRUE")).toBe(true)
        expect(factory.createFromString(boolType, "fAlSe")).toBe(false)
        // EMF: nothing but true or false, though go strconv.ParseBool takes them
        for (const literal of ["1", "0", "t", "T", "f", "F", "", "yes"]) {
            expect(() => factory.createFromString(boolType, literal)).toThrow(`the value '${literal}' is not a valid literal of 'EBoolean'`)
        }
        expect(factory.convertToString(boolType, true)).toBe("true")
        expect(factory.convertToString(boolType, false)).toBe("false")

        const numType = getEcoreFactory().createEDataType()
        numType.setName("EDouble")
        numType.setInstanceTypeName("double")
        pkg.getEClassifiers().add(numType)

        expect(factory.createFromString(numType, "42.5")).toBe(42.5)
        expect(factory.convertToString(numType, 42.5)).toBe("42.5")

        const dateType = getEcoreFactory().createEDataType()
        dateType.setName("EDate")
        dateType.setInstanceTypeName("Date")
        pkg.getEClassifiers().add(dateType)

        const dateStr = "2026-09-12T00:00:00.000Z"
        const dateVal = factory.createFromString(dateType, dateStr)
        expect(dateVal instanceof Date).toBe(true)
        expect(factory.convertToString(dateType, dateVal)).toBe(dateStr)

        const bytesType = getEcoreFactory().createEDataType()
        bytesType.setName("EByteArray")
        bytesType.setInstanceTypeName("Uint8Array")
        pkg.getEClassifiers().add(bytesType)

        // hexadecimal, as EMF and soft.go: every byte comes back, none is lost to a text encoding
        const bytes = factory.createFromString(bytesType, "0001fF")
        expect(bytes).toEqual(new Uint8Array([0, 1, 255]))
        expect(factory.convertToString(bytesType, new Uint8Array([0, 1, 255]))).toBe("0001FF")
        expect(factory.createFromString(bytesType, factory.convertToString(bytesType, new Uint8Array([0, 1, 255])))).toEqual(
            new Uint8Array([0, 1, 255])
        )
        expect(() => factory.createFromString(bytesType, "hello")).toThrow("the value 'hello' is not a valid literal of 'EByteArray'")
    })
})
