// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import fs from "fs"
import os from "os"
import path from "path"
import { expect } from "vitest"
import { createFileURI, EObject, EPackage, EResource, XMIProcessor } from "../internal.js"

// ecorePackage is an .ecore document of a package named name with the namespace urn:<name>, its root
// element carrying the attributes attrs, holding body.
export function ecorePackage(name: string, attrs: string, body: string): string {
    return `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
    xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" ${attrs}
    name="${name}" nsURI="urn:${name}" nsPrefix="${name}">
${body}
</ecore:EPackage>
`
}

export const noteClass = `  <eClassifiers xsi:type="ecore:EClass" name="Note">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="text" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
  </eClassifiers>`

export const dirs: string[] = []

// writeDocuments writes the documents by file name in a temporary directory, which it returns.
export function writeDocuments(documents: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schemalocation-"))
    dirs.push(dir)
    for (const [name, document] of Object.entries(documents)) {
        fs.writeFileSync(path.join(dir, name), document)
    }
    return dir
}

// loadDocument loads the document name of dir in a new resource set.
export function loadDocument(dir: string, name: string): EResource {
    return new XMIProcessor().loadSync(createFileURI(path.join(dir, name))!)
}

export function errorMessages(eResource: EResource): string {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
        .join("\n")
}

// annotationContent is the content i of the annotation of the package of the resource.
export function annotationContent(eResource: EResource, i: number): EObject {
    expect(errorMessages(eResource)).toBe("")
    const ePackage = eResource.eContents().get(0) as EPackage
    const eAnnotation = ePackage.getEAnnotation("meta")
    expect(eAnnotation).toBeTruthy()
    return eAnnotation!.getContents().get(i)
}
