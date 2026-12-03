// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import * as index from "./index.js"
import * as internal from "./internal.js"

describe("index", () => {
    // a generated class whose first super type is a class of the ecore package extends its extension
    // (<X>Ext) when there is one, else its implementation (<X>Impl): soft.gen classExtends
    test("exports the bases of a generated class", () => {
        const missing: string[] = []
        for (const classifier of internal.getEcorePackage().getEClassifiers().toArray()) {
            if (!internal.isEClass(classifier) || classifier.isInterface()) continue
            const name = classifier.getName()
            const base = name + "Ext" in internal ? name + "Ext" : name + "Impl"
            if (!(base in index)) missing.push(base)
        }
        for (const root of ["BasicEObject", "EObjectImpl", "HybridEObjectImpl", "EStoreEObjectImpl", "DynamicEObjectImpl"]) {
            if (!(root in index)) missing.push(root)
        }
        expect(missing).toEqual([])
    })

    test("exports the xml codec parts and the feature predicates", () => {
        for (const name of ["XMLEncoder", "XMLDecoder", "isContainer", "isBidirectional", "isContains", "isProxy", "isEUnsettableList"]) {
            expect(index).toHaveProperty(name)
        }
    })
})
