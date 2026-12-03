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
import { BinaryEncoder } from "./BinaryEncoder.js"
import {
    EClass,
    EList,
    EObject,
    EReference,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

// a library of persons and books, Person.borrowed and Book.borrowers many to many
function newBorrowModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("borrow")
    ePackage.setNsURI("http://borrow")
    ePackage.setEFactoryInstance(f.createEFactory())
    const newClass = (name: string): EClass => {
        const eClass = f.createEClass()
        eClass.setName(name)
        ePackage.getEClassifiers().add(eClass)
        return eClass
    }
    const newReference = (eClass: EClass, name: string, eType: EClass, containment: boolean): EReference => {
        const eReference = f.createEReference()
        eReference.setName(name)
        eReference.setEType(eType)
        eReference.setContainment(containment)
        eReference.setUpperBound(UNBOUNDED_MULTIPLICITY)
        eClass.getEStructuralFeatures().add(eReference)
        return eReference
    }
    const library = newClass("Library")
    const person = newClass("Person")
    const book = newClass("Book")
    for (const eClass of [person, book]) {
        const eAttribute = f.createEAttribute()
        eAttribute.setName("name")
        eAttribute.setEType(getEcorePackage().getEString())
        eClass.getEStructuralFeatures().add(eAttribute)
    }
    const persons = newReference(library, "persons", person, true)
    const books = newReference(library, "books", book, true)
    const borrowed = newReference(person, "borrowed", book, false)
    const borrowers = newReference(book, "borrowers", person, false)
    borrowed.setEOpposite(borrowers)
    borrowers.setEOpposite(borrowed)
    return { ePackage, library, person, book, persons, books, borrowed, borrowers }
}

type BorrowModel = ReturnType<typeof newBorrowModel>

function nameOf(o: EObject): unknown {
    return o.eGet(o.eClass().getEStructuralFeatureFromName("name")!)
}

// the borrowed and borrowers lists of every person and book of library
function describeLibrary(m: BorrowModel, library: EObject): string {
    let s = ""
    for (const [owners, list] of [
        [m.persons, m.borrowed],
        [m.books, m.borrowers]
    ]) {
        for (const o of (library.eGet(owners) as EList<EObject>).toArray()) {
            const values = (o.eGet(list) as EList<EObject>).toArray().map(nameOf)
            s += `${nameOf(o)}.${list.getName()}=[${values.join(" ")}] `
        }
    }
    return s
}

describe("BinaryDecoder order", () => {
    // both sides of a many-to-many reference keep their order in a binary round trip: the values
    // decoded into a list the opposite had partly filled were appended, not inserted at 0 as EMF's
    // BinaryResourceImpl does (audit G03)
    test("many to many", () => {
        const m = newBorrowModel()
        const factory = m.ePackage.getEFactoryInstance()!
        const library = factory.create(m.library)
        const named = (eClass: EClass, name: string, list: EReference): EObject => {
            const o = factory.create(eClass)
            o.eSet(eClass.getEStructuralFeatureFromName("name")!, name)
            ;(library.eGet(list) as EList<EObject>).add(o)
            return o
        }
        const persons = ["p0", "p1", "p2"].map((n) => named(m.person, n, m.persons))
        const books = ["b0", "b1", "b2", "b3"].map((n) => named(m.book, n, m.books))
        const borrowedBy = [
            [3, 1, 2],
            [2, 3, 0],
            [1, 0, 3, 2]
        ]
        borrowedBy.forEach((borrowed, i) => {
            for (const j of borrowed) {
                ;(persons[i].eGet(m.borrowed) as EList<EObject>).add(books[j])
            }
        })
        // the borrowers of b2 and b3 in an order of their own
        ;(books[2].eGet(m.borrowers) as EList<EObject>).moveTo(2, 0)
        ;(books[3].eGet(m.borrowers) as EList<EObject>).moveTo(0, 2)
        const before = describeLibrary(m, library)

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(m.ePackage)
        const eResource = rs.createResource(new URI("file:///borrow.bin"))
        eResource.eContents().add(library)
        const encoded = new BinaryEncoder(eResource).encode(eResource)
        expect(encoded.isOk(), encoded.isErr() ? encoded.error.message : "").toBeTruthy()

        const decoded = rs.createResource(new URI("file:///decoded.bin"))
        const result = new BinaryDecoder(decoded).decode(encoded.unwrap())
        expect(result.isOk(), result.isErr() ? result.error.message : "").toBeTruthy()
        expect(describeLibrary(m, decoded.eContents().get(0))).toBe(before)
    })
})
