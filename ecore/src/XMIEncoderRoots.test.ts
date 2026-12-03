// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { EClass, EPackage, EResource, EResourceSetImpl, getEcoreFactory, URI } from "./internal.js"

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
