// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClassExt, EPackageExt, getEcoreFactory, getEcorePackage, ImmutableEList, isEPackage } from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

describe("EPackageExt", () => {
    test("isEPackage", () => {
        expect(isEPackage(new EPackageExt())).toBeTruthy()
        expect(isEPackage(getEcorePackage())).toBeTruthy()
        expect(isEPackage(new EClassExt())).toBeFalsy()
        expect(isEPackage(null)).toBeFalsy()
        expect(isEPackage(undefined)).toBeFalsy()
        expect(isEPackage("http://package")).toBeFalsy()
    })
})

describe("ecore go parity", () => {
    test("renamed classifier", () => {
        const { p, c } = model()
        expect(p.getEClassifier("C")).toBe(c)
        c.setName("D")
        expect(p.getEClassifier("D")).toBe(c)
        expect(p.getEClassifier("C")).toBeNull()
    })

    // with two classifiers of the same name the first one is found, as EMF
    test("duplicate classifier name", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        const first = f.createEClass()
        first.setName("A")
        const second = f.createEClass()
        second.setName("A")
        ePackage.getEClassifiers().addAll(new ImmutableEList([first, second]))
        expect(ePackage.getEClassifier("A")).toBe(first)
    })

    // a miss does not rebuild the map; adding, removing or renaming a classifier does
    test("classifier miss", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage() as EPackageExt
        const eClass = f.createEClass()
        eClass.setName("A")
        ePackage.getEClassifiers().add(eClass)
        expect(ePackage.getEClassifier("B")).toBeNull()
        const map = ePackage._nameToClassifier
        expect(ePackage.getEClassifier("B")).toBeNull()
        expect(ePackage._nameToClassifier).toBe(map)

        const other = f.createEClass()
        other.setName("B")
        ePackage.getEClassifiers().add(other)
        expect(ePackage.getEClassifier("B")).toBe(other)
        other.setName("C")
        expect(ePackage.getEClassifier("B")).toBeNull()
        expect(ePackage.getEClassifier("C")).toBe(other)
        ePackage.getEClassifiers().remove(other)
        expect(ePackage.getEClassifier("C")).toBeNull()
        expect(ePackage.getEClassifier("A")).toBe(eClass)
    })
})
