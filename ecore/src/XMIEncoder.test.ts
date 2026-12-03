// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import fs from "fs"
import { afterEach, describe, expect, test } from "vitest"
import {
    EAnnotation,
    EClass,
    EPackage,
    EResource,
    EResourceSetImpl,
    ExtendedMetaData,
    getEcoreFactory,
    getEcorePackage,
    isEAnnotation,
    URI,
    XMICodec,
    XMIProcessor,
    XMLOptions
} from "./internal.js"
import {
    annotationContent,
    dirs,
    ecorePackage,
    errorMessages,
    loadDocument,
    noteClass,
    writeDocuments
} from "./testing/XMIDecoderSchemaLocation.js"
import { RobustnessModel } from "./testing/XMLEncoderRobustness.js"

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true })
    }
})

describe("XMIEncoder annotation contents", () => {
    // the contents of an annotation, a feature typed EObject, are saved with their type, as EMF saves
    // them, and load back as the objects they were
    test("saves the type of the contents", () => {
        const dir = writeDocuments({
            "notes.ecore": ecorePackage("notes", "", noteClass),
            "document.ecore": ecorePackage(
                "document",
                `xmlns:notes="urn:notes" xsi:schemaLocation="urn:notes notes.ecore"`,
                `  <eAnnotations source="meta">
    <contents xsi:type="notes:Note" text="a note"/>
    <contents xsi:type="ecore:EAnnotation" source="nested"/>
  </eAnnotations>`
            )
        })
        const eResource = loadDocument(dir, "document.ecore")
        expect(errorMessages(eResource)).toBe("")

        const saved = new XMIProcessor().saveToString(eResource)
        expect(saved).toContain(`<contents xsi:type="notes:Note" text="a note"/>`)
        expect(saved).toContain(`<contents xsi:type="ecore:EAnnotation" source="nested"/>`)

        // the saved document loads with the notes package registered, without its schema location
        const notes = eResource.eResourceSet()!.getPackageRegistry().getPackage("urn:notes")
        expect(notes).toBeTruthy()
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(notes!)
        const reloaded = eResourceSet.createResource(new URI("document.ecore"))
        reloaded.loadFromString(saved)
        const note = annotationContent(reloaded, 0)
        expect(note.eClass().getEPackage()).toBe(notes)
        expect(note.eGet(note.eClass().getEStructuralFeatureFromName("text")!)).toBe("a note")
        const nested = annotationContent(reloaded, 1)
        expect(isEAnnotation(nested)).toBe(true)
        expect((nested as EAnnotation).getSource()).toBe("nested")
    })
})

// a resource holding two packages, the class B of the second extending the class A of the first
function newRootsResource(): EResource {
    const f = getEcoreFactory()
    const newPackage = (name: string, className: string): [EPackage, EClass] => {
        const ePackage = f.createEPackage()
        ePackage.setName(name)
        ePackage.setNsURI("urn:" + name)
        ePackage.setNsPrefix(name)
        const eClass = f.createEClass()
        eClass.setName(className)
        ePackage.getEClassifiers().add(eClass)
        return [ePackage, eClass]
    }
    const [p1, a] = newPackage("p1", "A")
    const [p2, b] = newPackage("p2", "B")
    b.getESuperTypes().add(a)
    const resource = new EResourceSetImpl().createResource(new URI("file:///roots.ecore"))
    resource.eContents().add(p1)
    resource.eContents().add(p2)
    return resource
}

function messages(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
}

function load(document: string): EResource {
    const resource = new EResourceSetImpl().createResource(new URI("file:///loaded.ecore"))
    resource.loadFromString(document)
    return resource
}

// the resource holds the two packages of newRootsResource, B extending A
function expectRoots(resource: EResource) {
    expect(messages(resource)).toEqual([])
    expect(resource.eContents().size()).toBe(2)
    const p1 = resource.eContents().get(0) as EPackage
    const p2 = resource.eContents().get(1) as EPackage
    expect(p1.getName()).toBe("p1")
    expect(p2.getName()).toBe("p2")
    const b = p2.getEClassifier("B") as EClass
    expect(b.getESuperTypes().size()).toBe(1)
    expect(b.getESuperTypes().get(0)).toBe(p1.getEClassifier("A"))
}

// soft.go #283, audit F05
describe("XMI several roots", () => {
    // a resource with several roots is written in xmi:XMI, and read back with every root: the second
    // root was lost
    test("several roots", () => {
        const resource = newRootsResource()
        const saved = resource.saveToString()
        expect(messages(resource)).toEqual([])
        expect(saved.split("\n")[1]).toMatch(/^<xmi:XMI xmi:version="2.0"/)
        expect(saved).toContain(`<ecore:EPackage name="p1"`)
        expect(saved).toContain(`<ecore:EPackage name="p2"`)
        expect(saved.trim().endsWith("</xmi:XMI>")).toBe(true)
        expectRoots(load(saved))
    })

    // a document written by EMF with several roots in xmi:XMI loads with no error
    test("xmi:XMI written by EMF", () => {
        expectRoots(
            load(`<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore">
  <ecore:EPackage name="p1" nsURI="urn:p1" nsPrefix="p1">
    <eClassifiers xsi:type="ecore:EClass" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="A"/>
  </ecore:EPackage>
  <ecore:EPackage name="p2" nsURI="urn:p2" nsPrefix="p2">
    <eClassifiers xsi:type="ecore:EClass" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="B" eSuperTypes="/0/A"/>
  </ecore:EPackage>
</xmi:XMI>`)
        )
    })

    // a single root is written without xmi:XMI, as before
    test("single root", () => {
        const resource = newRootsResource()
        resource.eContents().removeAt(1)
        const saved = resource.saveToString()
        expect(saved).not.toContain("xmi:XMI")
        expect(saved).toContain(`<ecore:EPackage xmi:version="2.0"`)
    })

    // an XML document holds one root, as EMF's XMLSaveImpl writes it: the roots after the first are
    // not written, and the resource says so with a warning, where it was silent
    test("several roots in an XML document", () => {
        const f = getEcoreFactory()
        const resource = new EResourceSetImpl().createResource(new URI("file:///roots.xml"))
        for (const name of ["l1", "l2"]) {
            const p = f.createEPackage()
            p.setName(name)
            resource.eContents().add(p)
        }
        const saved = resource.saveToString()
        expect(messages(resource)).toEqual([])
        expect(resource.getWarnings().size()).toBe(1)
        expect(resource.getWarnings().get(0).message).toContain("2 root objects")
        expect(saved).toContain(`name="l1"`)
        expect(saved).not.toContain(`name="l2"`)
    })
})

describe("XMI ExtendedMetaData", () => {
    // an XMI document uses the ExtendedMetaData names only when the options give an ExtendedMetaData
    test("names of the features", () => {
        const m = new RobustnessModel()
        const f = getEcoreFactory()
        const label = f.createEAttribute()
        label.setName("label")
        label.setEType(getEcorePackage().getEString())
        const annotation = f.createEAnnotation()
        annotation.setSource("http:///org/eclipse/emf/ecore/util/ExtendedMetaData")
        annotation.getDetails().put("name", "the-label")
        label.getEAnnotations().add(annotation)
        m.root.getEStructuralFeatures().add(label)
        const eResource = m.newResource()
        const root = m.create(m.root)
        root.eSet(label, "a label")
        eResource.eContents().add(root)

        const codec = new XMICodec()
        const plain = new TextDecoder().decode(codec.newEncoder(eResource).encode(eResource).unwrap())
        expect(plain).toContain(' label="a label"')
        const named = new TextDecoder().decode(
            codec
                .newEncoder(eResource, new Map([[XMLOptions.EXTENDED_META_DATA, new ExtendedMetaData()]]))
                .encode(eResource)
                .unwrap()
        )
        expect(named).toContain(' the-label="a label"')

        const eReloaded = m.newResource()
        expect(codec.newDecoder(eReloaded).decode(new TextEncoder().encode(plain)).isOk()).toBeTruthy()
        expect(eReloaded.eContents().get(0).eGet(label)).toBe("a label")
    })
})
