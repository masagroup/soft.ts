// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { insertAll, pushAll } from "./Array.js"

describe("arrays", () => {
    test("pushAll appends, itself too", () => {
        const a = [1, 2]
        pushAll(a, [3, 4])
        expect(a).toEqual([1, 2, 3, 4])
        pushAll(a, a)
        expect(a).toEqual([1, 2, 3, 4, 1, 2, 3, 4])
    })

    test("insertAll inserts in place, itself too", () => {
        const a = [1, 2, 3]
        insertAll(a, 1, [7, 8])
        expect(a).toEqual([1, 7, 8, 2, 3])
        insertAll(a, 5, [9])
        expect(a).toEqual([1, 7, 8, 2, 3, 9])
        insertAll(a, 0, [])
        expect(a).toEqual([1, 7, 8, 2, 3, 9])
        const b = [1, 2]
        insertAll(b, 1, b)
        expect(b).toEqual([1, 1, 2, 2])
    })
})
