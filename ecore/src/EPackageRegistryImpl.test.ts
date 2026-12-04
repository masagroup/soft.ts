// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EPackage, EPackageRegistryImpl, getEcoreFactory } from "./internal.js"

function newPackage(nsURI: string): EPackage {
    const p = getEcoreFactory().createEPackage()
    p.setNsURI(nsURI)
    return p
}

// unregisterPackage removed the package of the nsURI, whichever it was, and could not find a package
// whose nsURI changed since its registration (soft.ts audit D14)
describe("EPackageRegistryImpl unregisterPackage", () => {
    test("removes the package", () => {
        const registry = new EPackageRegistryImpl()
        const p = newPackage("http://x")
        registry.registerPackage(p)
        registry.unregisterPackage(p)
        expect(registry.getPackage("http://x")).toBeNull()
    })

    test("keeps another package of the same nsURI", () => {
        const registry = new EPackageRegistryImpl()
        const p1 = newPackage("http://x")
        const p2 = newPackage("http://x")
        registry.registerPackage(p1)
        registry.unregisterPackage(p2)
        expect(registry.getPackage("http://x")).toBe(p1)
    })

    test("removes a package whose nsURI changed", () => {
        const registry = new EPackageRegistryImpl()
        const p = newPackage("http://x")
        registry.registerPackage(p)
        p.setNsURI("http://y")
        registry.unregisterPackage(p)
        expect(registry.getPackage("http://x")).toBeNull()
    })
})
