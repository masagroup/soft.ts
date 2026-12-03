// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { EcoreConstants, EDiagnostic, EResourceSetImpl, URI } from "./internal.js"
import { Encoder } from "./msgpack/Encoder.js"

const binarySignature = Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10])

// encode returns the signature and the version of a binary resource followed by the given values
function encode(values: unknown[]): Uint8Array {
    const e = new Encoder()
    e.encodeBinary(binarySignature)
    e.encodeNumber(0)
    for (const value of values) {
        e.encode(value)
    }
    return e.bytes()
}

// the values of the first object of an input, of the Ecore class name: id 0, package 0 (ns uri,
// no uri), class 0
function firstEcoreObject(name: string): unknown[] {
    return [0, 0, EcoreConstants.eNS_URI, -1, 0, name]
}

// the values of a new object of the Ecore class name, of id and class id, without features
function newEcoreObject(id: number, classID: number, name: string): unknown[] {
    return [id, 0, classID, name, 0]
}

// an input the metamodel does not allow is an error of decode and decodeObject, never a value of
// another type in a reference (soft.go audit G05)
describe("BinaryDecoder invalid input", () => {
    test.each([
        ["abstract class", [...firstEcoreObject("EClassifier"), 0], "abstract"],
        [
            "derived list",
            [...firstEcoreObject("EClass"), 1, "eAllAttributes", 1, ...newEcoreObject(1, 1, "EAttribute"), 0],
            "it is not saved"
        ],
        ["derived attribute", [...firstEcoreObject("EAttribute"), 1, "many", true, 0], "it is not saved"],
        [
            "container without its containment",
            [...firstEcoreObject("EClass"), 1, "ePackage", ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "it is not saved"
        ],
        [
            "object of another class in a list",
            [...firstEcoreObject("EPackage"), 1, "eClassifiers", 1, ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "is not a 'EClassifier'"
        ],
        [
            "object of another class in a map",
            [...firstEcoreObject("EAnnotation"), 1, "details", 1, ...newEcoreObject(1, 1, "EClass"), 0],
            "is not a 'EStringToStringMapEntry'"
        ],
        [
            "object of another class in super types",
            [...firstEcoreObject("EClass"), 1, "eSuperTypes", 1, ...newEcoreObject(1, 1, "EPackage"), 0],
            "is not a 'EClass'"
        ],
        [
            "object of another class in a single reference",
            [...firstEcoreObject("EAttribute"), 1, "eType", ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "is not a 'EClassifier'"
        ],
        ["null in a map", [...firstEcoreObject("EAnnotation"), 1, "details", 1, -1, 0], "a list holds no null"],
        ["unknown package without uri", [0, 0, "i", -1], "unable to find package 'i'"]
    ])("%s", (_, object, message) => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///invalid.bin"))
        new BinaryDecoder(eResource).decode(encode([1, ...object]))
        const messages = eResource
            .getErrors()
            .toArray()
            .map((d: EDiagnostic) => d.message)
        expect(messages.length).toBeGreaterThan(0)
        expect(messages[0]).toContain(message)

        const other = new EResourceSetImpl().createResource(new URI("file:///invalid.bin"))
        const result = new BinaryDecoder(other).decodeObject(encode(object))
        expect(result.isErr()).toBeTruthy()
        expect(result.isErr() ? result.error.message : "").toContain(message)
    })
})
