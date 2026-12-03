// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { DataTypeConversions } from "./internal.js"

const invalid = (literal: string) => `the value '${literal}' is not a valid literal of 'T'`

describe("DataTypeConversions", () => {
    test("anyToString", () => {
        expect(DataTypeConversions.anyToString(null)).toBe("")
        expect(DataTypeConversions.anyToString(undefined)).toBe("")
        expect(DataTypeConversions.anyToString(3)).toBe("3")
        expect(DataTypeConversions.stringToString({ toString: () => "o" })).toBe("o")
    })

    test("boolean", () => {
        expect(DataTypeConversions.booleanFromString("True", "T")).toBe(true)
        expect(DataTypeConversions.booleanFromString("false", "T")).toBe(false)
        for (const literal of ["", "1", "yes"]) {
            expect(() => DataTypeConversions.booleanFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.booleanToString(true)).toBe("true")
        expect(DataTypeConversions.booleanToString(null)).toBe("")
    })

    test("integer", () => {
        expect(DataTypeConversions.integerFromString("+42", "T")).toBe(42)
        expect(DataTypeConversions.integerFromString("-007", "T")).toBe(-7)
        for (const literal of ["", " 1", "1.0", "1e3", "0x10", "NaN"]) {
            expect(() => DataTypeConversions.integerFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.integerFromString("32767", "T", -32768, 32767)).toBe(32767)
        expect(() => DataTypeConversions.integerFromString("-32769", "T", -32768, 32767)).toThrow(invalid("-32769"))
        // a long beyond 2^53 - 1 is not rounded: a number cannot hold it exactly
        expect(DataTypeConversions.integerFromString("9007199254740991", "T")).toBe(Number.MAX_SAFE_INTEGER)
        expect(DataTypeConversions.integerFromString("-9007199254740991", "T")).toBe(Number.MIN_SAFE_INTEGER)
        for (const literal of [
            "9007199254740992",
            "9007199254740993",
            "-9007199254740993",
            "9223372036854775807",
            "123456789012345678901"
        ]) {
            expect(() => DataTypeConversions.integerFromString(literal, "T")).toThrow(invalid(literal))
        }
    })

    test("float", () => {
        expect(DataTypeConversions.floatFromString("1.5e3", "T")).toBe(1500)
        expect(DataTypeConversions.floatFromString(".5", "T")).toBe(0.5)
        expect(DataTypeConversions.floatFromString("1.", "T")).toBe(1)
        // as Go and Java write them
        expect(DataTypeConversions.floatFromString("+Inf", "T")).toBe(Infinity)
        expect(DataTypeConversions.floatFromString("-Infinity", "T")).toBe(-Infinity)
        expect(DataTypeConversions.floatFromString("NaN", "T")).toBeNaN()
        for (const literal of ["", "x", "1,5", "1e400", "0x10"]) {
            expect(() => DataTypeConversions.floatFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.floatFromString("3.4e38", "T", true)).toBe(3.4e38)
        expect(() => DataTypeConversions.floatFromString("3.5e38", "T", true)).toThrow(invalid("3.5e38"))
        expect(DataTypeConversions.numberToString(1.5)).toBe("1.5")
    })

    test("float whitespace", () => {
        // the characters up to U+0020 around the number are ignored, as Java String.trim in Double.valueOf
        expect(DataTypeConversions.floatFromString(" 10", "T")).toBe(10)
        expect(DataTypeConversions.floatFromString("10 ", "T")).toBe(10)
        expect(DataTypeConversions.floatFromString("\t10", "T")).toBe(10)
        expect(DataTypeConversions.floatFromString("\n\r\u0000-1.5e3\u001f ", "T")).toBe(-1500)
        expect(DataTypeConversions.floatFromString(" NaN ", "T")).toBeNaN()
        expect(DataTypeConversions.floatFromString(" -Infinity", "T")).toBe(-Infinity)
        expect(DataTypeConversions.floatFromString(" 3.4e38 ", "T", true)).toBe(3.4e38)
        // neither inside the number nor another space (no-break space, em space)
        for (const literal of [" ", "1 0", "- 1", " 10", "10 "]) {
            expect(() => DataTypeConversions.floatFromString(literal, "T")).toThrow(invalid(literal))
        }
        // an integer or a decimal keeps it, as Java Integer.valueOf and new BigDecimal
        expect(() => DataTypeConversions.integerFromString(" 10", "T")).toThrow(invalid(" 10"))
        expect(() => DataTypeConversions.decimalFromString(" 10", "T")).toThrow(invalid(" 10"))
        expect(DataTypeConversions.decimalFromString("1.5", "T")).toBe(1.5)
        expect(() => DataTypeConversions.decimalFromString("1e400", "T")).toThrow(invalid("1e400"))
    })

    test("byte", () => {
        expect(DataTypeConversions.byteFromString("-128", "T")).toBe(128)
        expect(DataTypeConversions.byteFromString("255", "T")).toBe(255)
        expect(DataTypeConversions.byteFromString("0", "T")).toBe(0)
        for (const literal of ["", "a", "-129", "256"]) {
            expect(() => DataTypeConversions.byteFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.byteToString(128)).toBe("-128")
        expect(DataTypeConversions.byteToString(127)).toBe("127")
        expect(DataTypeConversions.byteToString(-1)).toBe("-1")
        expect(DataTypeConversions.byteToString(null)).toBe("")
    })

    test("char", () => {
        expect(DataTypeConversions.charFromString("65", "T")).toBe(65)
        expect(DataTypeConversions.charFromString("A", "T")).toBe(65)
        expect(DataTypeConversions.charFromString("é", "T")).toBe(0xe9)
        // not an int32: the first character, as EMF and Go
        expect(DataTypeConversions.charFromString("99999999999", "T")).toBe("9".charCodeAt(0))
        for (const literal of ["", "-1", "256", "€"]) {
            expect(() => DataTypeConversions.charFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.charToString(65)).toBe("65")
    })

    test("bytes", () => {
        expect(DataTypeConversions.bytesFromString("", "T")).toStrictEqual(new Uint8Array())
        expect(DataTypeConversions.bytesFromString("00ff7F", "T")).toStrictEqual(Uint8Array.from([0, 255, 127]))
        // the last digit of an odd length is a byte, as EMF hexStringToBytes
        expect(DataTypeConversions.bytesFromString("1", "T")).toStrictEqual(Uint8Array.from([1]))
        expect(DataTypeConversions.bytesFromString("123", "T")).toStrictEqual(Uint8Array.from([0x12, 3]))
        for (const literal of ["ab cd", "zz", "0x00"]) {
            expect(() => DataTypeConversions.bytesFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.bytesToString(Uint8Array.from([0, 255, 0x7f, 0xa0]))).toBe("00FF7FA0")
        expect(DataTypeConversions.bytesToString(new Uint8Array())).toBe("")
        expect(DataTypeConversions.bytesToString(null)).toBe("")
    })

    test("date", () => {
        const date = (...fields: number[]) =>
            new Date(Date.UTC(fields[0], fields[1] - 1, fields[2], fields[3] ?? 0, fields[4] ?? 0, fields[5] ?? 0, fields[6] ?? 0))
        const cases: [string, Date][] = [
            // RFC 3339, as written by soft.ts and soft.go
            ["2020-05-12T17:33:10.770Z", date(2020, 5, 12, 17, 33, 10, 770)],
            ["2020-05-12T17:33:10Z", date(2020, 5, 12, 17, 33, 10)],
            ["2020-05-12T17:33:10.123456789Z", date(2020, 5, 12, 17, 33, 10, 123)],
            ["2020-05-12T19:33:10.770+02:00", date(2020, 5, 12, 17, 33, 10, 770)],
            ["2020-05-12T15:03:10-02:30", date(2020, 5, 12, 17, 33, 10)],
            // the EMF formats, in UTC without a time zone
            ["2020-05-12T19:33:10.770+0200", date(2020, 5, 12, 17, 33, 10, 770)],
            ["2020-05-12T17:33:10.770", date(2020, 5, 12, 17, 33, 10, 770)],
            ["2020-05-12T17:33:10", date(2020, 5, 12, 17, 33, 10)],
            ["2020-05-12T17:33", date(2020, 5, 12, 17, 33)],
            ["2020-05-12", date(2020, 5, 12)],
            ["2020-02-29", date(2020, 2, 29)]
        ]
        for (const [literal, expected] of cases) {
            expect(DataTypeConversions.dateFromString(literal, "T"), literal).toStrictEqual(expected)
        }
        const early = DataTypeConversions.dateFromString("0050-01-02", "T")!
        expect(early.getUTCFullYear()).toBe(50)
        expect(DataTypeConversions.dateFromString("", "T")).toBeNull()
        for (const literal of [
            "x",
            "2020-13-01",
            "2019-02-29",
            "2020-05-12T24:00",
            "2020-05-12T17:33Z",
            "2020-05-12T17:33:10+25:00",
            "2020-5-12",
            "12/05/2020"
        ]) {
            expect(() => DataTypeConversions.dateFromString(literal, "T")).toThrow(invalid(literal))
        }
        expect(DataTypeConversions.dateToString(date(2020, 5, 12, 17, 33, 10, 770))).toBe("2020-05-12T17:33:10.770Z")
        expect(DataTypeConversions.dateToString(null)).toBe("")
    })
})
