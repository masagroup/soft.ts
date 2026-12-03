// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { expect } from "vitest"
import {
    EAttribute,
    EClass,
    EModelElement,
    EObject,
    EPackage,
    EReference,
    EResource,
    EResourceSet,
    EResourceSetImpl,
    ExtendedMetaData,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    XMLOptions
} from "../internal.js"

export const extendedMetaDataURI = "http:///org/eclipse/emf/ecore/util/ExtendedMetaData"

// a library package of namespace http://lib with a document root holding the prefixes and the
// schemas of a document
export class DocumentRootModel {
    ePackage: EPackage
    library: EClass
    book: EClass
    name: EAttribute
    books: EReference
    documentRoot: EClass
    prefixMap: EReference
    schemaLocation: EReference
    rootLibrary: EReference

    constructor(qualified: boolean = true) {
        const f = getEcoreFactory()
        const setMetaData = (eElement: EModelElement, details: Record<string, string>) => {
            const eAnnotation = f.createEAnnotation()
            eAnnotation.setSource(extendedMetaDataURI)
            for (const [key, value] of Object.entries(details)) {
                eAnnotation.getDetails().put(key, value)
            }
            eElement.getEAnnotations().add(eAnnotation)
        }
        this.ePackage = f.createEPackage()
        this.ePackage.setName("lib")
        this.ePackage.setNsPrefix("lib")
        this.ePackage.setNsURI("http://lib")
        this.ePackage.setEFactoryInstance(f.createEFactory())
        if (!qualified) {
            setMetaData(this.ePackage, { qualified: "false" })
        }

        this.book = f.createEClass()
        this.book.setName("Book")
        const bookName = f.createEAttribute()
        bookName.setName("name")
        bookName.setEType(getEcorePackage().getEString())
        this.book.getEStructuralFeatures().add(bookName)
        this.ePackage.getEClassifiers().add(this.book)

        this.library = f.createEClass()
        this.library.setName("Library")
        this.name = f.createEAttribute()
        this.name.setName("name")
        this.name.setEType(getEcorePackage().getEString())
        this.library.getEStructuralFeatures().add(this.name)
        this.books = f.createEReference()
        this.books.setName("books")
        this.books.setEType(this.book)
        this.books.setContainment(true)
        this.books.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.library.getEStructuralFeatures().add(this.books)
        this.ePackage.getEClassifiers().add(this.library)

        const newReference = (name: string, eType: EClass, details: Record<string, string>): EReference => {
            const eReference = f.createEReference()
            eReference.setName(name)
            eReference.setEType(eType)
            eReference.setContainment(true)
            setMetaData(eReference, details)
            this.documentRoot.getEStructuralFeatures().add(eReference)
            return eReference
        }
        this.documentRoot = f.createEClass()
        this.documentRoot.setName("DocumentRoot")
        setMetaData(this.documentRoot, { name: "" })
        this.ePackage.getEClassifiers().add(this.documentRoot)
        this.prefixMap = newReference("xMLNSPrefixMap", getEcorePackage().getEStringToStringMapEntry(), { name: "xmlns:prefix" })
        this.prefixMap.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.prefixMap.setTransient(true)
        this.schemaLocation = newReference("xSISchemaLocation", getEcorePackage().getEStringToStringMapEntry(), {
            name: "xsi:schemaLocation"
        })
        this.schemaLocation.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.schemaLocation.setTransient(true)
        this.rootLibrary = newReference("library", this.library, { name: "library", namespace: "##targetNamespace" })
    }

    // newResourceSet returns a resource set knowing the package; an unqualified package is also the
    // package of the documents without namespace
    newResourceSet(): EResourceSet {
        const rs = new EResourceSetImpl()
        const registry = rs.getPackageRegistry()
        registry.registerPackage(this.ePackage)
        if (!new ExtendedMetaData().isQualified(this.ePackage)) {
            const getPackage = registry.getPackage.bind(registry)
            const getFactory = registry.getFactory.bind(registry)
            registry.getPackage = (nsURI: string) => (nsURI == "" ? this.ePackage : getPackage(nsURI))
            registry.getFactory = (nsURI: string) => (nsURI == "" ? this.ePackage.getEFactoryInstance() : getFactory(nsURI))
        }
        return rs
    }
}

export function options(entries: [string, any][] = []): Map<string, any> {
    return new Map<string, any>([[XMLOptions.EXTENDED_META_DATA, new ExtendedMetaData()], ...entries])
}

export function decodeDocument(eResource: EResource, document: string): EObject {
    eResource.loadFromString(document, options())
    expect(
        eResource
            .getErrors()
            .toArray()
            .map((e) => e.message)
    ).toEqual([])
    expect(eResource.eContents().size()).toBe(1)
    return eResource.eContents().get(0)
}

export function encodeDocument(eResource: EResource, opts: Map<string, any> = options()): string {
    const document = eResource.saveToString(opts)
    expect(
        eResource
            .getErrors()
            .toArray()
            .map((e) => e.message)
    ).toEqual([])
    return document
}
