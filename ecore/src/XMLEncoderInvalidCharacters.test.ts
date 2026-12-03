// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import {
    EAttribute,
    EClass,
    EList,
    EObject,
    EPackage,
    EResource,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    invalidXMLCharacter,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

// a class Library with a name and many-valued tags, written as elements
class Model {
    ePackage: EPackage
    library: EClass
    name: EAttribute
    tags: EAttribute

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("lib")
        this.ePackage.setNsPrefix("lib")
        this.ePackage.setNsURI("http://lib")
        this.ePackage.setEFactoryInstance(f.createEFactory())
        this.library = f.createEClass()
        this.library.setName("Library")
        this.ePackage.getEClassifiers().add(this.library)
        this.name = f.createEAttribute()
        this.name.setName("name")
        this.name.setEType(getEcorePackage().getEString())
        this.tags = f.createEAttribute()
        this.tags.setName("tags")
        this.tags.setEType(getEcorePackage().getEString())
        this.tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.library.getEStructuralFeatures().add(this.name)
        this.library.getEStructuralFeatures().add(this.tags)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("file:///library.xml"))
    }

    create(): EObject {
        return this.ePackage.getEFactoryInstance()!.create(this.library)
    }
}

function messages(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
}

// a string holding a character no XML document can hold is a save error: it was written raw and
// the document did not load in soft.go nor EMF (soft.go #282, audit F04)
describe("XMLEncoder invalid characters", () => {
    const invalids = [
        "a\x01b",
        "a\x00b",
        "a" + String.fromCharCode(0xfffe) + "b",
        "a" + String.fromCharCode(0xffff) + "b",
        "a\uD800b",
        "a\uDC00b"
    ]

    test.each(invalids.flatMap((value) => [false, true].map((asElement) => [JSON.stringify(value), value, asElement] as const)))(
        "%s, as element: %s",
        (_, value, asElement) => {
            const m = new Model()
            const library = m.create()
            if (asElement) {
                ;(library.eGet(m.tags) as EList<string>).add(value)
            } else {
                library.eSet(m.name, value)
            }
            const r = m.newResource()
            r.eContents().add(library)
            expect(r.saveToBuffer()).toBeNull()
            expect(messages(r)).toHaveLength(1)
            expect(messages(r)[0]).toContain("was found")
        }
    )

    // what XML can hold is written, and read back
    test("valid characters", () => {
        const m = new Model()
        const value = "tab\tline\ncr\r é € \u{1F600} �"
        const library = m.create()
        library.eSet(m.name, value)
        ;(library.eGet(m.tags) as EList<string>).add(value)
        const r = m.newResource()
        r.eContents().add(library)
        const document = r.saveToString()
        expect(messages(r)).toEqual([])

        const decoded = m.newResource()
        decoded.loadFromString(document)
        expect(messages(decoded)).toEqual([])
        const loaded = decoded.eContents().get(0)
        expect(loaded.eGet(m.name)).toBe(value)
        expect((loaded.eGet(m.tags) as EList<string>).toArray()).toEqual([value])
    })

    test("invalidXMLCharacter", () => {
        expect(invalidXMLCharacter("a\x01b")).toBe("An invalid XML character (Unicode: 0x1) was found")
        expect(invalidXMLCharacter("a" + String.fromCharCode(0xfffe))).toBe("An invalid XML character (Unicode: 0xFFFE) was found")
        expect(invalidXMLCharacter("\u{1F600}")).toBe("")
        expect(invalidXMLCharacter("")).toBe("")
    })
})
