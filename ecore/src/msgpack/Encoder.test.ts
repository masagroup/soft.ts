// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { Decoder } from "./Decoder.js"
import { Encoder } from "./Encoder.js"
import { ExtData } from "./Extension.js"

describe("msgpack", () => {
    test("nil as bytes and string", () => {
        const decoder = new Decoder(Uint8Array.from([0xc0, 0xc0, 0x05]))
        expect(decoder.decodeBinary()).toBeNull()
        expect(decoder.decodeString()).toBe("")
        expect(decoder.decodeNumber()).toBe(5)
    })

    test("negative fixint", () => {
        const encoder = new Encoder()
        encoder.encode(-5)
        expect(new Decoder(encoder.bytes()).decode()).toBe(-5)
    })

    test.each([2 ** 60, -(2 ** 60), 2 ** 63, -(2 ** 63)])("large integer %d", (value) => {
        const encoder = new Encoder()
        encoder.encodeNumber(value)
        const bytes = encoder.bytes()
        expect(bytes[0]).toBe(value > 0 ? 0xcf : 0xd3)
        expect(new Decoder(bytes).decodeNumber()).toBe(value)
    })

    test("float32", () => {
        const encoder = new Encoder()
        encoder.encodeFloat32(1.5)
        const bytes = encoder.bytes()
        expect(bytes[0]).toBe(0xca)
        expect(new Decoder(bytes).decodeNumber()).toBe(1.5)
    })
})

describe("msgpack decoded bytes", () => {
    // decoded bytes are a copy: a view shared the input buffer, which its caller may reuse, and kept
    // all of it alive (soft.ts audit C07)
    test("a byte array does not share the input buffer", () => {
        const input = Uint8Array.from([0xc4, 0x03, 0x01, 0x02, 0x03])
        const bytes = new Decoder(input).decodeBinary()!
        input.fill(0)
        expect(Array.from(bytes)).toEqual([1, 2, 3])
        expect(bytes.buffer.byteLength).toBe(3)
    })

    test("the data of an unknown extension does not share the input buffer", () => {
        const input = Uint8Array.from([0xd4, 0x10, 0x07])
        const ext = new Decoder(input).decode() as ExtData
        input.fill(0)
        expect(ext.type).toBe(0x10)
        expect(Array.from(ext.data)).toEqual([7])
    })
})
