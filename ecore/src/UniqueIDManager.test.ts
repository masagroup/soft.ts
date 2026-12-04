// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import id128 from "id128"
import { instance, mock } from "ts-mockito"
import { describe, expect, test } from "vitest"
import { EObject, IncrementalIDManager, ULIDManager, UUIDManager } from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

describe("IDManager", () => {
    describe("IncrementalIDManager", () => {
        test("invalid", () => {
            const m = new IncrementalIDManager()
            expect(m.getEObject("invalid")).toBeNull()
        })

        test("register", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            expect(m.getID(eObject)).toBeUndefined()

            m.register(eObject)
            m.register(eObject)
            const id = m.getID(eObject)
            expect(id).not.toBeUndefined()
            expect(m.getEObject(id)).toBe(eObject)
        })

        test("unregister", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.unRegister(eObject)
            expect(m.getID(eObject)).toBeUndefined()

            m.register(eObject)
            const id = m.getID(eObject)
            expect(id).not.toBeUndefined()

            m.unRegister(eObject)
            expect(m.getID(eObject)).toBeUndefined()
            expect(m.getDetachedID(eObject)).toBe(id)

            m.register(eObject)
            expect(m.getID(eObject)).toBe(id)
            expect(m.getDetachedID(eObject)).toBeUndefined()
        })

        test("setID-undefined", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)

            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBe(2)

            m.setID(eObject, null)
            expect(m.getID(eObject)).toBeUndefined()

            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBe(2)
        })

        test("setID-number", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBe(2)
            expect(m.getEObject(2)).toBe(eObject)
        })

        test("setID-string", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.setID(eObject, "2")
            expect(m.getID(eObject)).toBe(2)
            expect(m.getEObject(2)).toBe(eObject)
        })

        test("clear", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)

            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBe(2)

            m.clear()
            expect(m.getID(eObject)).toBeUndefined()
        })

        test("detached", () => {
            const m = new IncrementalIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.register(eObject)
            const id = m.getID(eObject)
            m.unRegister(eObject)
            expect(m.getID(eObject)).toBeUndefined()
            expect(m.getDetachedID(eObject)).toBe(id)
        })
    })

    describe("UUIDManager", () => {
        test("undefined", () => {
            const m = new UUIDManager()
            expect(m.getEObject(undefined)).toBeNull()
        })

        test("null", () => {
            const m = new UUIDManager()
            expect(m.getEObject(null)).toBeNull()
        })

        test("invalid", () => {
            const m = new UUIDManager()
            try {
                m.getEObject("invalid")
            } catch (err) {
                expect(err instanceof id128.Exception.InvalidEncoding).toBeTruthy()
            }
        })

        test("register", () => {
            const m = new UUIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            expect(m.getID(eObject)).toBeUndefined()

            m.register(eObject)
            m.register(eObject)
            const id = m.getID(eObject)
            expect(id).not.toBeUndefined()
            expect(m.getEObject(id)).toBe(eObject)
        })

        test("unregister", () => {
            const m = new UUIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.unRegister(eObject)
            expect(m.getID(eObject)).toBeUndefined()

            m.register(eObject)
            const id = m.getID(eObject)
            expect(id).not.toBeUndefined()

            m.unRegister(eObject)
            expect(m.getID(eObject)).toBeUndefined()
            expect(m.getDetachedID(eObject)).toBe(id)

            m.register(eObject)
            expect(m.getID(eObject)).toBe(id)
            expect(m.getDetachedID(eObject)).toBeUndefined()
        })

        test("setID-undefined", () => {
            const m = new UUIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            const uuid = id128.Uuid4.fromCanonical("d96dc8e1-a25c-4431-b58e-c39df80c64da")
            m.setID(eObject, uuid)
            expect(m.getID(eObject)).toBe(uuid)

            m.setID(eObject, null)
            expect(m.getID(eObject)).toBeUndefined()

            m.setID(eObject, uuid)
            expect(m.getID(eObject)).toBe(uuid)
        })

        test("setID-invalid", () => {
            const m = new UUIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBeUndefined()
        })

        test("clear", () => {
            const m = new UUIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            const uuid = id128.Uuid4.fromCanonical("d96dc8e1-a25c-4431-b58e-c39df80c64da")

            m.setID(eObject, uuid)
            expect(m.getID(eObject)).toBe(uuid)

            m.clear()
            expect(m.getID(eObject)).toBeUndefined()
        })
    })

    describe("ULIDManager", () => {
        test("invalid", () => {
            const m = new UUIDManager()
            try {
                m.getEObject("invalid")
            } catch (err) {
                expect(err instanceof id128.Exception.InvalidEncoding).toBeTruthy()
            }
        })

        test("register", () => {
            const m = new ULIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            expect(m.getID(eObject)).toBeUndefined()

            m.register(eObject)
            m.register(eObject)
            const id = m.getID(eObject)
            expect(id).not.toBeUndefined()
            expect(m.getEObject(id)).toBe(eObject)
        })

        test("setID-undefined", () => {
            const m = new ULIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            const ulid = id128.Ulid.fromCanonical("01HNBCDR3FC57NH9V4VNQ3VPYD")
            m.setID(eObject, ulid)
            expect(m.getID(eObject)).toBe(ulid)

            m.setID(eObject, null)
            expect(m.getID(eObject)).toBeUndefined()

            m.setID(eObject, ulid)
            expect(m.getID(eObject)).toBe(ulid)
        })

        test("setID-invalid", () => {
            const m = new ULIDManager()
            const mockObject = mock<EObject>()
            const eObject = instance(mockObject)
            m.setID(eObject, 2)
            expect(m.getID(eObject)).toBeUndefined()
        })
    })
})

describe("IDManager ids", () => {
    test("incremental ids are distinct", () => {
        const m = new IncrementalIDManager()
        const a = instance(mock<EObject>())
        const b = instance(mock<EObject>())
        m.register(a)
        m.register(b)
        expect(m.getID(a)).toBe(0)
        expect(m.getID(b)).toBe(1)
        expect(m.getEObject(0)).toBe(a)
        expect(m.getEObject(1)).toBe(b)
        expect(m.getEObject("1")).toBe(b)
    })

    test("incremental ids after setID", () => {
        const m = new IncrementalIDManager()
        const a = instance(mock<EObject>())
        const b = instance(mock<EObject>())
        const c = instance(mock<EObject>())
        m.setID(a, 5)
        m.register(b)
        expect(m.getID(b)).toBe(6)
        // a lower id doesn't make the next id go back
        m.setID(c, 2)
        const d = instance(mock<EObject>())
        m.register(d)
        expect(m.getID(d)).toBe(7)
    })

    test("incremental invalid ids", () => {
        const m = new IncrementalIDManager()
        const a = instance(mock<EObject>())
        m.setID(a, 12)
        expect(m.getEObject("12abc")).toBeNull()
        expect(m.getEObject("12")).toBe(a)
    })

    // an id out of range, negative or not a safe integer, or a text that is not the decimal of an
    // id, is an error and the object keeps its id; null removes the id
    test("incremental ids out of range", () => {
        const m = new IncrementalIDManager()
        const a = instance(mock<EObject>())
        m.setID(a, 100)
        for (const id of [-1, -5, 1.5, NaN, Infinity, 2 ** 53, -1n, 2n ** 64n, "-1", "+100", "0100", " 100", "1e2", true]) {
            expect(() => m.setID(a, id), String(id)).toThrow()
            expect(m.getID(a), String(id)).toBe(100)
        }
        expect(m.getEObject("100")).toBe(a)
        expect(m.getEObject(100n)).toBe(a)
        for (const id of ["+100", "0100", -1, 2n ** 64n]) {
            expect(m.getEObject(id), String(id)).toBeNull()
        }
        m.setID(a, "0")
        expect(m.getID(a)).toBe(0)
        m.setID(a, null)
        expect(m.getID(a)).toBeUndefined()
    })

    // an object attached again does not take its detached id back from the object that has it now:
    // it gets a new id
    test("incremental detached id taken", () => {
        const m = new IncrementalIDManager()
        const b = instance(mock<EObject>())
        const d = instance(mock<EObject>())
        m.setID(b, 100)
        m.unRegister(b)
        m.setID(d, 100)
        m.register(b)
        expect(m.getID(d)).toBe(100)
        expect(m.getEObject(100)).toBe(d)
        expect(m.getID(b)).toBe(101)
        expect(m.getEObject(101)).toBe(b)
        expect(m.getDetachedID(b)).toBeUndefined()
        m.unRegister(b)
        expect(m.getDetachedID(b)).toBe(101)
    })

    test("uuid getEObject with an invalid id", () => {
        const m = new UUIDManager()
        expect(m.getEObject("foo")).toBeNull()
        expect(m.getEObject(new Uint8Array(3))).toBeNull()
    })

    test("ulid getEObject with an invalid id", () => {
        const m = new ULIDManager()
        expect(m.getEObject("foo")).toBeNull()
    })
})

describe("ecore go parity", () => {
    test("UniqueIDManager id taken from previous owner", () => {
        const m = new IncrementalIDManager()
        const { f, c } = model()
        const { p } = model()
        const a = p.getEFactoryInstance().create(p.getEClassifier("C") as any)
        const b = p.getEFactoryInstance().create(p.getEClassifier("C") as any)
        m.setID(a, 1)
        m.setID(b, 1)
        expect(m.getEObject(1)).toBe(b)
        expect(m.getID(a)).toBeUndefined()
    })
})
