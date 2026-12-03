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
import { EClassifier, EcoreConstants, EDiagnostic, EPackage, EResource, EResourceSetImpl, URI } from "./internal.js"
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

// the values of the first object of an input, an EPackage: id 0, package 0 (ns uri, no uri), class 0
const firstEPackage = [0, 0, EcoreConstants.eNS_URI, -1, 0, "EPackage"]

// packageWithClasses returns the values of an input: a package whose eClassifiers holds n new
// classes named c1 to cn, then eClassifiers again with the classes of ids again, if given
function packageWithClasses(n: number, again?: number[]): unknown[] {
    const values: unknown[] = [1, ...firstEPackage]
    // feature 1 "eClassifiers": n new classes (id, package 0, class 1, "EClass" the first time),
    // with their feature 1 "name" (named the first time)
    values.push(1, "eClassifiers", n)
    for (let i = 1; i <= n; i++) {
        values.push(i, 0, 1)
        if (i == 1) {
            values.push("EClass", 1, "name")
        } else {
            values.push(1)
        }
        values.push(`c${i}`, 0)
    }
    // feature 1 again, with the classes decoded before
    if (again) {
        values.push(1, again.length, ...again)
    }
    // end of the features of the package
    values.push(0)
    return values
}

function decodeValues(values: unknown[]): EResource {
    const eResource = new EResourceSetImpl().createResource(new URI("file:///list.bin"))
    new BinaryDecoder(eResource).decode(encode(values))
    return eResource
}

function errors(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d: EDiagnostic) => d.message)
}

describe("BinaryDecoder list", () => {
    // a list feature given again with values the list does not hold all is refused (audit G04)
    test.each([
        ["fewer", [1]],
        ["none", []],
        ["others", [2, 3]]
    ])("again with other values: %s", (_, again) => {
        const eResource = decodeValues(packageWithClasses(3, again))
        const messages = errors(eResource)
        expect(messages.length).toBeGreaterThan(0)
        expect(messages[0]).toContain("invalid list")
    })

    // a list feature given again with the same values in another order takes that order
    test("again in another order", () => {
        const eResource = decodeValues(packageWithClasses(4, [3, 1, 4, 2]))
        expect(errors(eResource)).toEqual([])
        const ePackage = eResource.eContents().get(0) as EPackage
        const names = ePackage
            .getEClassifiers()
            .toArray()
            .map((c: EClassifier) => c.getName())
        expect(names).toEqual(["c3", "c1", "c4", "c2"])
    })
})
