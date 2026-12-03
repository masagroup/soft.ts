// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { afterEach, describe, expect, test } from "vitest"
import { createFileURI, EClass, EDiagnostic, EPackage, EResource, EResourceSetImpl, URI } from "./internal.js"
import fs from "fs"
import path from "path"
import {
    annotationContent,
    dirs,
    ecorePackage,
    errorMessages,
    loadDocument,
    noteClass,
    writeDocuments
} from "./testing/XMIDecoderSchemaLocation.js"

// cyclePackage is a package of the classes A, B and C, with the super types given by class
function cyclePackage(superTypes: Record<string, string>): string {
    let s = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="cycle" nsURI="http://example.com/cycle" nsPrefix="cycle">
`
    for (const name of ["A", "B", "C"]) {
        s += `  <eClassifiers xsi:type="ecore:EClass" name="${name}"`
        const supers = superTypes[name]
        if (supers) {
            s += ` eSuperTypes="${supers}"`
        }
        s += `>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="${name.toLowerCase()}">
      <eType xsi:type="ecore:EDataType" href="http://www.eclipse.org/emf/2002/Ecore#//EString"/>
    </eStructuralFeatures>
  </eClassifiers>
`
    }
    return s + "</ecore:EPackage>\n"
}

function load(document: string): EResource {
    const eResource = new EResourceSetImpl().createResource(new URI("file:///cycle.ecore"))
    eResource.loadFromString(document)
    return eResource
}

function errors(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d: EDiagnostic) => d.message)
}

describe("XMIDecoder super types cycle", () => {
    // a package whose super types close a cycle loads with an error, without recursing without end
    test.each([
        ["self", { A: "#//A" }],
        ["two classes", { A: "#//B", B: "#//A" }],
        ["forward and back", { B: "#//C", C: "#//B" }],
        ["three classes", { A: "#//B", B: "#//C", C: "#//A" }],
        ["above a cycle", { A: "#//B", B: "#//A", C: "#//A" }]
    ])("%s", (_, superTypes: Record<string, string>) => {
        const messages = errors(load(cyclePackage(superTypes)))
        expect(messages.length, messages.join("\n")).toBe(1)
        expect(messages[0]).toContain("cycle of super types")
    })

    // a hierarchy without cycle, diamond included, loads without error
    test("diamond", () => {
        const eResource = load(cyclePackage({ B: "#//A", C: "#//A #//B" }))
        expect(errors(eResource)).toEqual([])
        const c = (eResource.eContents().get(0) as EPackage).getEClassifier("C") as EClass
        expect(c.getEAllAttributes().size()).toBe(3)
    })
})

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

describe("XMIDecoder xsi:schemaLocation", () => {
    // a package named by xsi:schemaLocation loads from its location, relative to the document, when the
    // registry does not know its namespace, and is registered in the registry of the resource set
    test("loads the package of a location", () => {
        const dir = writeDocuments({
            "notes.ecore": ecorePackage("notes", "", noteClass),
            "document.ecore": ecorePackage(
                "document",
                `xmlns:notes="urn:notes" xsi:schemaLocation="urn:notes notes.ecore"`,
                `  <eAnnotations source="meta"><contents xsi:type="notes:Note" text="a note"/></eAnnotations>`
            )
        })
        const eResource = loadDocument(dir, "document.ecore")
        const note = annotationContent(eResource, 0)
        expect(note.eClass().getName()).toBe("Note")
        expect(note.eGet(note.eClass().getEStructuralFeatureFromName("text")!)).toBe("a note")

        const eResourceSet = eResource.eResourceSet()!
        const notes = eResourceSet.getPackageRegistry().getPackage("urn:notes")
        expect(notes).toBeTruthy()
        expect(note.eClass().getEPackage()).toBe(notes)
        expect(eResourceSet.getResources().size()).toBe(2)
    })

    // the package of a schema location loads with its own schema locations
    test("loads chained locations", () => {
        const dir = writeDocuments({
            "c.ecore": ecorePackage("c", "", noteClass),
            "b.ecore": ecorePackage(
                "b",
                `xmlns:c="urn:c" xsi:schemaLocation="urn:c c.ecore"`,
                noteClass + `\n  <eAnnotations source="meta"><contents xsi:type="c:Note" text="in b"/></eAnnotations>`
            ),
            "a.ecore": ecorePackage(
                "a",
                `xmlns:b="urn:b" xsi:schemaLocation="urn:b b.ecore"`,
                `  <eAnnotations source="meta"><contents xsi:type="b:Note" text="in a"/></eAnnotations>`
            )
        })
        const eResource = loadDocument(dir, "a.ecore")
        expect(annotationContent(eResource, 0).eClass().getEPackage()!.getNsURI()).toBe("urn:b")

        const b = eResource.eResourceSet()!.getResource(createFileURI(path.join(dir, "b.ecore"))!, false)
        expect(b).toBeTruthy()
        expect(annotationContent(b!, 0).eClass().getEPackage()!.getNsURI()).toBe("urn:c")
    })

    // two packages naming each other in xsi:schemaLocation load once each: the package being loaded is
    // the one of the cycle
    test("loads a cycle of locations once", () => {
        const dir = writeDocuments({
            "a.ecore": ecorePackage(
                "a",
                `xmlns:b="urn:b" xsi:schemaLocation="urn:b b.ecore"`,
                noteClass + `\n  <eAnnotations source="meta"><contents xsi:type="b:Note" text="in a"/></eAnnotations>`
            ),
            "b.ecore": ecorePackage(
                "b",
                `xmlns:a="urn:a" xsi:schemaLocation="urn:a a.ecore"`,
                noteClass + `\n  <eAnnotations source="meta"><contents xsi:type="a:Note" text="in b"/></eAnnotations>`
            )
        })
        const eResource = loadDocument(dir, "a.ecore")
        const a = eResource.eContents().get(0) as EPackage
        expect(annotationContent(eResource, 0).eClass().getEPackage()!.getNsURI()).toBe("urn:b")

        const eResourceSet = eResource.eResourceSet()!
        expect(eResourceSet.getResources().size()).toBe(2)
        const b = eResourceSet.getResource(createFileURI(path.join(dir, "b.ecore"))!, false)
        expect(b).toBeTruthy()
        expect(annotationContent(b!, 0).eClass().getEPackage()).toBe(a)
    })

    // a schema location that does not load leaves the namespace unknown, the diagnostic naming the
    // location, and is not kept in the resource set
    test("reports a location that does not load", () => {
        const dir = writeDocuments({
            "document.ecore": ecorePackage(
                "document",
                `xmlns:notes="urn:notes" xsi:schemaLocation="urn:notes gone.ecore"`,
                `  <eAnnotations source="meta"><contents xsi:type="notes:Note" text="a note"/></eAnnotations>`
            )
        })
        const eResource = loadDocument(dir, "document.ecore")
        const message = errorMessages(eResource)
        expect(message).toContain("Package {'notes'='urn:notes'} not found")
        expect(message).toContain("gone.ecore")
        expect(eResource.eResourceSet()!.getResources().size()).toBe(1)
    })
})
