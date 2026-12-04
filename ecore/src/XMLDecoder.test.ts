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
    EDiagnostic,
    EList,
    EMap,
    EObject,
    EObjectInternal,
    EOperation,
    EPackage,
    EReference,
    EResource,
    EResourceImpl,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    IllegalValueDiagnostic,
    ImmutableEList,
    IncrementalIDManager,
    UNBOUNDED_MULTIPLICITY,
    URI,
    UUIDManager,
    XMICodec,
    XMLCodec,
    XMLDecoder,
    XMLOptions
} from "./internal.js"
import { createModel, streamOf } from "./testing/CodecRegressions.js"
import { newLinksResourceSet } from "./testing/EResourceNoURI.js"
import { XMIDecoder } from "./XMIDecoder.js"
import { encoder, model } from "./testing/GoParityCodecs.js"
import { decodeDocument, DocumentRootModel, encodeDocument, extendedMetaDataURI, options } from "./testing/XMLSchemaLocation.js"

describe("XMLDecoder", () => {
    test("many-valued data type element content", () => {
        const { resourceSet, tags } = createModel()
        const eResource = resourceSet.createResource(new URI("a.xml"))
        eResource.loadFromString(
            `<?xml version="1.0" encoding="UTF-8"?>\n` +
                `<p:Node xmlns:p="urn:codec-regressions"><tags>a</tags><tags> b </tags><tags></tags><tags><![CDATA[<c>]]></tags></p:Node>`
        )
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        const eObject = eResource.eContents().get(0)
        expect((eObject.eGet(tags) as EList<string>).toArray()).toEqual(["a", " b ", "", "<c>"])
    })

    test("empty attribute is not null", () => {
        const { resourceSet, name } = createModel()
        const eResource = resourceSet.createResource(new URI("a.xml"))
        eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>\n<p:Node xmlns:p="urn:codec-regressions" name=""/>`)
        const eObject = eResource.eContents().get(0)
        expect(eObject.eIsSet(name)).toBeTruthy()
        expect(eObject.eGet(name)).toBe("")
    })

    test("decodeAsync multibyte character split across chunks", async () => {
        const { resourceSet, name } = createModel()
        const eResource = resourceSet.createResource(new URI("a.xml"))
        const bytes = new TextEncoder().encode(
            `<?xml version="1.0" encoding="UTF-8"?>\n<p:Node xmlns:p="urn:codec-regressions" name="é€"/>`
        )
        const split = bytes.indexOf(0xc3) + 1
        await new XMLDecoder(eResource).decodeAsync(streamOf(bytes.subarray(0, split), bytes.subarray(split)))
        expect(eResource.eContents().get(0).eGet(name)).toBe("é€")
    })

    test("same document proxies", () => {
        const { resourceSet, nodeClass, ePackage } = createModel()
        const eResource = resourceSet.createResource(new URI("http://host/dir/a.xml"))
        const decoder = new XMLDecoder(eResource) as any
        const factory = ePackage.getEFactoryInstance()

        const sameDocument = factory.create(nodeClass)
        decoder.handleProxy(sameDocument, "a.xml#//@children.0")
        expect((sameDocument as EObjectInternal).eProxyURI()!.fragment).toBe("//@children.0")

        const otherDocument = factory.create(nodeClass)
        decoder.handleProxy(otherDocument, "b.xml#//@children.0")

        expect(decoder._sameDocumentProxies).toEqual([sameDocument])
    })
})

describe("XMLDecoder long list", () => {
    // a long many-valued feature loads every item, in document order
    test("loads a long list in order", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("long")
        ePackage.setNsPrefix("long")
        ePackage.setNsURI("urn:long")
        const root = factory.createEClass()
        root.setName("Root")
        const item = factory.createEClass()
        item.setName("Item")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        item.getEStructuralFeatures().add(name)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(item)
        items.setContainment(true)
        items.setUpperBound(-1)
        root.getEStructuralFeatures().add(items)
        ePackage.getEClassifiers().add(root)
        ePackage.getEClassifiers().add(item)

        const n = 2000
        let document = `<?xml version="1.0" encoding="UTF-8"?>\n<long:Root xmlns:long="urn:long">\n`
        for (let i = 0; i < n; i++) document += `  <items name="item${i}"/>\n`
        document += "</long:Root>\n"

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const resource = rs.createResource(new URI("long.xml"))
        resource.loadFromString(document)
        expect(resource.getErrors().isEmpty()).toBeTruthy()
        const list = resource.eContents().get(0).eGet(items) as EList<EObject>
        expect(list.size()).toBe(n)
        expect(list.get(0).eGet(name)).toBe("item0")
        expect(list.get(n - 1).eGet(name)).toBe("item" + (n - 1))
    })

    // a long many-valued data type feature loads every value, in document order
    test("loads a long data type list in order", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("tags")
        ePackage.setNsPrefix("tags")
        ePackage.setNsURI("urn:tags")
        const root = factory.createEClass()
        root.setName("Root")
        const tags = factory.createEAttribute()
        tags.setName("tags")
        tags.setEType(getEcorePackage().getEString())
        tags.setUpperBound(-1)
        root.getEStructuralFeatures().add(tags)
        ePackage.getEClassifiers().add(root)

        const n = 2000
        let document = `<?xml version="1.0" encoding="UTF-8"?>\n<tags:Root xmlns:tags="urn:tags">\n`
        for (let i = 0; i < n; i++) document += `  <tags>tag${i}</tags>\n`
        document += "</tags:Root>\n"

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const resource = rs.createResource(new URI("tags.xml"))
        resource.loadFromString(document)
        expect(resource.getErrors().isEmpty()).toBeTruthy()
        const list = resource.eContents().get(0).eGet(tags) as EList<string>
        expect(list.size()).toBe(n)
        expect(list.get(0)).toBe("tag0")
        expect(list.get(n - 1)).toBe("tag" + (n - 1))
    })
})

describe("XMLDecoder", () => {
    test("reports an xsi:type of an undeclared prefix as a package of the empty namespace", () => {
        const { rs } = newLinksResourceSet()
        const r = rs.createResource(new URI("test.xml"))
        const xml =
            `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<links:Node xmlns:links="http://links" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
            `<next xsi:type="undeclared:Node"/></links:Node>`
        new XMLDecoder(r).decode(new TextEncoder().encode(xml))
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).message).toContain("Package {'undeclared'=''} not found")
    })
})

describe("XMLDecoder go parity", () => {
    test("an invalid literal is reported and not set", () => {
        const m = model("http://p1")
        const r = m.rs.createResource(new URI("file:///c.xml"))
        new XMLDecoder(r).decode(encoder.encode(`<p:C xmlns:p="http://p1" count="12x" s="n"/>`))
        expect(r.getErrors().size()).toBe(1)
        // a refused value is told from the other diagnostics (soft.go #253)
        const illegal = r.getErrors().get(0)
        expect(illegal).toBeInstanceOf(IllegalValueDiagnostic)
        if (illegal instanceof IllegalValueDiagnostic) {
            expect(illegal.feature).toBe(m.count)
            expect(illegal.dataType).toBe(m.count.getEType())
            expect(illegal.value).toBe("12x")
            expect(illegal.location).toBe("file:///c.xml")
            expect(illegal.name).toBe("IllegalValueDiagnostic")
        }
        const o = r.eContents().get(0)
        expect(o.eIsSet(m.count)).toBeFalsy()
        expect(o.eGet(m.s)).toBe("n")
    })

    // each refused token of a list written as one attribute is reported, the accepted ones are kept
    test("an invalid literal in a list is reported, the others are kept", () => {
        const m = model("http://p1l")
        const counts = getEcoreFactory().createEAttribute()
        counts.setName("counts")
        counts.setEType(m.count.getEType())
        counts.setUpperBound(UNBOUNDED_MULTIPLICITY)
        m.c.getEStructuralFeatures().add(counts)
        const r = m.rs.createResource(new URI("file:///c.xml"))
        new XMLDecoder(r).decode(encoder.encode(`<p:C xmlns:p="http://p1l" counts="1 x 3 y"/>`))
        const refused = r
            .getErrors()
            .toArray()
            .map((d) => {
                expect(d).toBeInstanceOf(IllegalValueDiagnostic)
                expect((d as IllegalValueDiagnostic).feature).toBe(counts)
                return (d as IllegalValueDiagnostic).value
            })
        expect(refused).toEqual(["x", "y"])
        expect((r.eContents().get(0).eGet(counts) as EList<number>).toArray()).toEqual([1, 3])
    })

    test("an invalid enum literal does not lose the resource", () => {
        const m = model("http://p2")
        const r = m.rs.createResource(new URI("file:///c.xml"))
        new XMLDecoder(r).decode(encoder.encode(`<p:C xmlns:p="http://p2" e="zz" s="n"/>`))
        expect(r.getErrors().size()).toBe(1)
        expect(r.eContents().size()).toBe(1)
        expect(r.eContents().get(0).eGet(m.s)).toBe("n")
    })

    test("diagnostics of a resource without uri", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("q")
        p.setNsPrefix("q")
        p.setNsURI("http://q")
        p.setEFactoryInstance(f.createEFactory())
        const c = f.createEClass()
        c.setName("C")
        p.getEClassifiers().add(c)
        const refs = f.createEReference()
        refs.setName("refs")
        refs.setEType(c)
        refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
        c.getEStructuralFeatures().add(refs)
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(p)

        const r = rs.createResource(null!)
        new XMLDecoder(r).decode(encoder.encode(`<q:Unknown xmlns:q="http://q"/>`))
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).location).toBe("")
    })

    // the diagnostics give the 1-based line and column of the document where the error is read
    // (soft.go a81009b)
    test("diagnostics give the line and column of the document", () => {
        const { rs } = newLinksResourceSet()
        const r = rs.createResource(new URI("file:///c.xml"))
        new XMLDecoder(r).decode(
            encoder.encode(`<links:Node xmlns:links="http://links">
  <next/>
  <nope/>
</links:Node>`)
        )
        expect(r.getErrors().size()).toBe(1)
        const diagnostic = r.getErrors().get(0) as EDiagnostic
        expect(diagnostic.message).toBe("Feature nope not found")
        expect(diagnostic.line).toBe(3)
        expect(diagnostic.column).toBe(10)
    })

    // in a resource without uri, an href is the proxy uri as it is written, not resolved nor dropped
    // (soft.go 56dc96f)
    test("proxies of a resource without uri", () => {
        for (const href of ["other.xml#//@next", "file:///other.xml#/"]) {
            for (const document of [
                `<links:Node xmlns:links="http://links"><next href="${href}"/></links:Node>`,
                `<links:Node xmlns:links="http://links" next="${href}"/>`
            ]) {
                const { rs, next } = newLinksResourceSet()
                const r = rs.createResource(null!)
                new XMLDecoder(r).decode(encoder.encode(document))
                expect(r.getErrors().isEmpty()).toBeTruthy()
                const eProxy = r.eContents().get(0).eGetResolve(next, false) as EObjectInternal
                expect(eProxy.eIsProxy()).toBeTruthy()
                expect(eProxy.eProxyURI()?.toString()).toBe(href)
            }
        }
    })

    test("xmi:id", () => {
        const doc = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" xmi:id="0" name="p">
  <eClassifiers xsi:type="ecore:EClass" xmi:id="1" name="A" eSuperTypes="2"/>
  <eClassifiers xsi:type="ecore:EClass" xmi:id="2" name="B"/>
</ecore:EPackage>`
        for (const withIDManager of [false, true]) {
            const r = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
            if (withIDManager) r.setObjectIDManager(new (class extends IncrementalIDManager {})())
            new XMIDecoder(r).decode(encoder.encode(doc))
            expect(r.getErrors().isEmpty()).toBeTruthy()
            const ePackage = r.eContents().get(0) as EPackage
            const a = ePackage.getEClassifier("A") as EClass
            expect(a.getESuperTypes().toArray()).toEqual([ePackage.getEClassifier("B")])
        }
    })
})

function newTagListModel(): { ePackage: EPackage; tags: EAttribute; counts: EAttribute } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("tags")
    ePackage.setNsPrefix("tags")
    ePackage.setNsURI("urn:tags")
    const root = f.createEClass()
    root.setName("Root")
    const tags = f.createEAttribute()
    tags.setName("tags")
    tags.setEType(getEcorePackage().getEString())
    tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
    root.getEStructuralFeatures().add(tags)
    const counts = f.createEAttribute()
    counts.setName("counts")
    counts.setEType(getEcorePackage().getEInt())
    counts.setUpperBound(UNBOUNDED_MULTIPLICITY)
    root.getEStructuralFeatures().add(counts)
    ePackage.getEClassifiers().add(root)
    return { ePackage, tags, counts }
}

describe("XMLDecoder data type list", () => {
    // a list written as one XML attribute is split on white space, as EMF reads it, instead of
    // being dropped
    test("a list written as one attribute is split on white space", () => {
        const { ePackage, tags, counts } = newTagListModel()
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("tags.xml"))
        eResource.loadFromString(
            '<?xml version="1.0" encoding="UTF-8"?>\n<tags:Root xmlns:tags="urn:tags" tags=" alpha  beta\tgamma " counts="1 2 3"/>'
        )
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        const root = eResource.eContents().get(0)
        expect((root.eGet(tags) as EList<string>).toArray()).toEqual(["alpha", "beta", "gamma"])
        expect((root.eGet(counts) as EList<number>).toArray()).toEqual([1, 2, 3])
    })
})

describe("XMLDecoder errors", () => {
    // the children of a root element of an unknown package are not read as roots: the unknown root
    // is reported, and its content skipped as the content of an element in error (soft.go 728ef2c)
    test("the children of an unknown root element are not read as roots", () => {
        for (const [document, message] of [
            [
                `<x:Root xmlns:x="http://unknown" xmlns:links="http://links"><links:Node/><links:Node/></x:Root>`,
                "Package {'x'='http://unknown'} not found"
            ],
            [`<Root xmlns="http://unknown" xmlns:links="http://links"><links:Node/><links:Node/></Root>`, "URI http://unknown not found"]
        ]) {
            const { rs } = newLinksResourceSet()
            const r = rs.createResource(new URI("file:///c.xml"))
            new XMLDecoder(r).decode(encoder.encode(document))
            expect(r.eContents().size()).toBe(0)
            expect(r.getErrors().isEmpty()).toBeFalsy()
            expect(r.getErrors().get(0).message).toBe(message)
        }
    })

    // an unknown element, nested content included, must not cost the known siblings after it
    test("unknown element keeps later siblings", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("lenient")
        ePackage.setNsPrefix("lenient")
        ePackage.setNsURI("urn:lenient")
        const rootClass = factory.createEClass()
        rootClass.setName("Root")
        const itemClass = factory.createEClass()
        itemClass.setName("Item")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        itemClass.getEStructuralFeatures().add(name)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(itemClass)
        items.setContainment(true)
        items.setUpperBound(UNBOUNDED_MULTIPLICITY)
        rootClass.getEStructuralFeatures().add(items)
        ePackage.getEClassifiers().add(rootClass)
        ePackage.getEClassifiers().add(itemClass)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("lenient.xml"))
        eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<lenient:Root xmlns:lenient="urn:lenient">
  <items name="first"/>
  <unknown><nested><deeper/></nested></unknown>
  <items name="second"/>
</lenient:Root>`)

        expect(eResource.eContents().size()).toBe(1)
        const root = eResource.eContents().get(0)
        const list = root.eGet(items) as EList<EObject>
        expect(list.size()).toBe(2)
        expect(list.get(1).eGet(name)).toBe("second")
        expect(eResource.getErrors().isEmpty()).toBeFalsy()
    })

    // a data type contained by no package is reported as a load error instead of crashing the decode
    test("data type with no package is reported", () => {
        const factory = getEcoreFactory()

        // deliberately never added to the package's classifiers
        const detached = factory.createEDataType()
        detached.setName("Detached")
        detached.setInstanceTypeName("string")

        const single = factory.createEAttribute()
        single.setName("value")
        single.setEType(detached)

        const many = factory.createEAttribute()
        many.setName("values")
        many.setEType(detached)
        many.setUpperBound(UNBOUNDED_MULTIPLICITY)

        const eClass = factory.createEClass()
        eClass.setName("Root")
        eClass.getEStructuralFeatures().add(single)
        eClass.getEStructuralFeatures().add(many)

        const ePackage = factory.createEPackage()
        ePackage.setName("detachedtype")
        ePackage.setNsPrefix("d")
        ePackage.setNsURI("http://masa/test/detachedtype")
        ePackage.getEClassifiers().add(eClass)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("detachedtype.xml"))
        expect(() =>
            eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<d:Root xmlns:d="http://masa/test/detachedtype" value="7" values="1 2 3"/>`)
        ).not.toThrow()

        const errors = eResource.getErrors()
        expect(errors.isEmpty()).toBeFalsy()
        const reported = errors
            .toArray()
            .map((d) => d.message)
            .join("\n")
        expect(reported).toContain("Detached")
        expect(reported).toContain("value")
    })
})

// An element of a feature of abstract type without xsi:type creates no object, and is reported as
// a class not found, as EMF's XMLHandler.createObjectFromFeatureType reports it
// (validateCreateObjectFromFactory): the element and its attributes were dropped silently. An href
// without type name to a reference of abstract type is reported the same way (soft.go audit F09).
describe("XMLDecoder abstract feature type", () => {
    function newModel() {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("lib")
        ePackage.setNsPrefix("lib")
        ePackage.setNsURI("http://lib")
        const named = factory.createEClass()
        named.setName("Named")
        named.setAbstract(true)
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        named.getEStructuralFeatures().add(name)
        const book = factory.createEClass()
        book.setName("Book")
        book.getESuperTypes().add(named)
        const library = factory.createEClass()
        library.setName("Library")
        library.getESuperTypes().add(named)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(named)
        items.setContainment(true)
        items.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(items)
        const books = factory.createEReference()
        books.setName("books")
        books.setEType(book)
        books.setContainment(true)
        books.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(books)
        const any = factory.createEReference()
        any.setName("any")
        any.setEType(named)
        library.getEStructuralFeatures().add(any)
        ePackage.getEClassifiers().addAll(new ImmutableEList([named, book, library]))
        return { ePackage, name, items, books, any }
    }

    function decode(ePackage: EPackage, document: string) {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("library.xml"))
        eResource.loadFromString('<?xml version="1.0" encoding="UTF-8"?>\n' + document)
        const messages = eResource
            .getErrors()
            .toArray()
            .map((e) => e.message)
        return { root: eResource.eContents().get(0), messages }
    }

    test("an element of abstract type is reported", () => {
        const { ePackage, name, items, books } = newModel()
        const { root, messages } = decode(
            ePackage,
            '<lib:Library xmlns:lib="http://lib" name="l"><items name="i0"/><books name="b0"/></lib:Library>'
        )
        expect(messages).toEqual(["Class {'http://lib':'Named'} not found"])
        expect((root.eGet(items) as EList<EObject>).size()).toBe(0)
        expect((root.eGet(books) as EList<EObject>).toArray().map((b) => b.eGet(name))).toEqual(["b0"])
    })

    test.each([
        ["href attribute", '<lib:Library xmlns:lib="http://lib" name="l" any="other.xml#//x"/>'],
        ["href element", '<lib:Library xmlns:lib="http://lib" name="l"><any href="other.xml#//x"/></lib:Library>']
    ])("an %s of abstract type is reported", (_, document) => {
        const { ePackage, any } = newModel()
        const { root, messages } = decode(ePackage, document)
        expect(messages).toEqual(["Class {'http://lib':'Named'} not found"])
        expect(root.eGet(any)).toBeNull()
    })
})

// An xsi:nil element of an object feature, as the encoder writes an unsettable feature set to nil,
// creates no object, and the elements after it are read in the object holding it: it took that
// object off the stack of the decoder, so the next element was read in its parent.
describe("XMLDecoder xsi:nil", () => {
    test("the Ecore package round-trips in XMI", () => {
        const source = getEcorePackage()
        const codec = new XMICodec()
        const bytes = codec.newEncoder(source.eResource()!)!.encode(source.eResource()!).unwrapOr(null)
        expect(bytes).not.toBeNull()
        const document = new TextDecoder().decode(bytes!)
        expect(document).toContain('<eType xsi:nil="true"/>')

        const decoded = new EResourceImpl()
        decoded.setURI(new URI(source.getNsURI()))
        new EResourceSetImpl().getResources().add(decoded)
        const result = codec.newDecoder(decoded)!.decode(bytes!)
        expect(result.isOk()).toBe(true)
        expect(
            decoded
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        const pkg = decoded.eContents().get(0) as EPackage
        const eObject = pkg.getEClassifier("EObject") as EClass
        const sourceOperations = source.getEObject().getEOperations()
        expect(eObject.getEOperations().size()).toBe(sourceOperations.size())
        for (let i = 0; i < sourceOperations.size(); i++) {
            const want = sourceOperations.get(i) as EOperation
            const got = eObject.getEOperations().get(i) as EOperation
            expect(got.getName()).toBe(want.getName())
            expect(got.getEParameters().size()).toBe(want.getEParameters().size())
        }
    })
})

// xsi:nil is read as an xsd:boolean ("true" or "1"), as EMF's XMLHandler.isNull, and it is never a
// feature: xsi:nil="false" on an object element was reported as "Feature nil not found" (soft.go
// audit F08)
describe("XMLDecoder xsi:nil boolean", () => {
    test("1 is null and false is no feature", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        ePackage.setName("lib")
        ePackage.setNsPrefix("lib")
        ePackage.setNsURI("urn:lib")
        const library = f.createEClass()
        library.setName("Library")
        const writer = f.createEClass()
        writer.setName("Writer")
        const name = f.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        writer.getEStructuralFeatures().add(name)
        const tags = f.createEAttribute()
        tags.setName("tags")
        tags.setEType(getEcorePackage().getEString())
        tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
        library.getEStructuralFeatures().add(tags)
        const note = f.createEAttribute()
        note.setName("note")
        note.setEType(getEcorePackage().getEString())
        note.setUnsettable(true)
        library.getEStructuralFeatures().add(note)
        const optional = f.createEReference()
        optional.setName("optional")
        optional.setEType(writer)
        optional.setContainment(true)
        library.getEStructuralFeatures().add(optional)
        ePackage.getEClassifiers().add(library)
        ePackage.getEClassifiers().add(writer)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("lib.xml"))
        eResource.loadFromString(
            '<?xml version="1.0" encoding="UTF-8"?>\n' +
                '<lib:Library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:lib="urn:lib">' +
                '<note xsi:nil=" 1 "/><tags>a</tags><tags xsi:nil="1"/><optional xsi:nil="false" name="w"/>' +
                "</lib:Library>"
        )
        expect(
            eResource
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        const root = eResource.eContents().get(0)
        expect(root.eIsSet(note)).toBeTruthy()
        expect(root.eGet(note)).toBeNull()
        expect((root.eGet(tags) as EList<string | null>).toArray()).toEqual(["a", null])
        expect((root.eGet(optional) as EObject).eGet(name)).toBe("w")
    })
})

class Model {
    ePackage: EPackage
    root: EClass
    item: EClass
    items: EReference
    refs: EReference

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("robust")
        this.ePackage.setNsPrefix("robust")
        this.ePackage.setNsURI("urn:robust")
        this.root = f.createEClass()
        this.root.setName("Root")
        this.item = f.createEClass()
        this.item.setName("Item")
        const name = f.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        this.item.getEStructuralFeatures().add(name)
        this.items = f.createEReference()
        this.items.setName("items")
        this.items.setEType(this.item)
        this.items.setContainment(true)
        this.items.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.refs = f.createEReference()
        this.refs.setName("refs")
        this.refs.setEType(this.item)
        this.refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.root.getEStructuralFeatures().add(this.items)
        this.root.getEStructuralFeatures().add(this.refs)
        this.ePackage.getEClassifiers().add(this.root)
        this.ePackage.getEClassifiers().add(this.item)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("robust.xml"))
    }
}

function joinedMessages(eResource: EResource): string {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
        .join("\n")
}

describe("XMLDecoder robustness", () => {
    const malformed = `<?xml version="1.0" encoding="UTF-8"?>
<robust:Root xmlns:robust="urn:robust">
  <items name="first">
</robust:Root>`

    // a malformed document is reported as an error of the resource, not thrown
    test("malformed document is a resource error", () => {
        const eResource = new Model().newResource()
        expect(() => eResource.loadFromString(malformed)).not.toThrow()
        expect(eResource.getErrors().isEmpty()).toBeFalsy()
    })

    // the decoders return the error of a malformed document instead of throwing
    test("malformed document is a decode error", async () => {
        const m = new Model()
        const bytes = new TextEncoder().encode(malformed)
        const codec = new XMLCodec()

        const decoded = codec.newDecoder(m.newResource()).decode(bytes)
        expect(decoded.isErr()).toBeTruthy()

        const decodedObject = codec.newDecoder(m.newResource()).decodeObject(bytes)
        expect(decodedObject.isErr()).toBeTruthy()

        const stream = () =>
            new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(bytes)
                    controller.close()
                }
            })
        await expect(codec.newDecoder(m.newResource()).decodeAsync(stream())).rejects.toBeTruthy()
        await expect(codec.newDecoder(m.newResource()).decodeObjectAsync(stream())).rejects.toBeTruthy()
    })

    // a list of IDREFs is split on any white space, an empty one clearing the list
    test("IDREF list white space", () => {
        const m = new Model()
        const eResource = m.newResource()
        eResource.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<robust:Root xmlns:robust="urn:robust" refs="  #//@items.0 &#9; #//@items.1&#10;">
  <items name="first"/>
  <items name="second"/>
</robust:Root>`)
        expect(joinedMessages(eResource)).toBe("")
        const root = eResource.eContents().get(0)
        const refs = root.eGet(m.refs) as EList<EObject>
        const items = root.eGet(m.items) as EList<EObject>
        expect(refs.toArray()).toEqual(items.toArray())

        const eEmpty = m.newResource()
        eEmpty.loadFromString(`<?xml version="1.0" encoding="UTF-8"?>
<robust:Root xmlns:robust="urn:robust" refs="">
  <items name="first"/>
</robust:Root>`)
        expect(joinedMessages(eEmpty)).toBe("")
        expect((eEmpty.eContents().get(0).eGet(m.refs) as EList<EObject>).isEmpty()).toBeTruthy()
    })

    // an id the id manager refuses is reported as an error of the resource, not thrown
    test("invalid id attribute is a resource error", () => {
        const eResource = new Model().newResource()
        eResource.setObjectIDManager(new UUIDManager())
        expect(() =>
            eResource.loadFromString(
                `<?xml version="1.0" encoding="UTF-8"?>
<robust:Root xmlns:robust="urn:robust" id="not-a-uuid"/>`,
                new Map([[XMLOptions.ID_ATTRIBUTE_NAME, "id"]])
            )
        ).not.toThrow()
        expect(eResource.getErrors().isEmpty()).toBeFalsy()
    })

    // the version and encoding of the XML declaration are read with either quote
    test("single quoted XML declaration", () => {
        const decoder = new XMLCodec().newDecoder(new Model().newResource()) as any
        decoder.decode(
            new TextEncoder().encode(`<?xml version='1.1' encoding='ISO-8859-1'?>
<robust:Root xmlns:robust="urn:robust"/>`)
        )
        expect(decoder.getXMLVersion()).toBe("1.1")
        expect(decoder.getEncoding()).toBe("ISO-8859-1")
    })
})

// a library of books and writers, a book having readers and a writer the books it read, opposite
// of each other
class Library {
    ePackage: EPackage
    library: EClass
    book: EClass
    writer: EClass
    name: EAttribute
    books: EReference
    writers: EReference
    author: EReference
    readers: EReference
    read: EReference

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("lib")
        this.ePackage.setNsPrefix("lib")
        this.ePackage.setNsURI("http://lib")
        this.ePackage.setEFactoryInstance(f.createEFactory())
        const newClass = (name: string) => {
            const eClass = f.createEClass()
            eClass.setName(name)
            this.ePackage.getEClassifiers().add(eClass)
            return eClass
        }
        const newReference = (eClass: EClass, name: string, eType: EClass, many: boolean, containment: boolean) => {
            const eReference = f.createEReference()
            eReference.setName(name)
            eReference.setEType(eType)
            eReference.setContainment(containment)
            if (many) eReference.setUpperBound(UNBOUNDED_MULTIPLICITY)
            eClass.getEStructuralFeatures().add(eReference)
            return eReference
        }
        this.library = newClass("Library")
        this.book = newClass("Book")
        this.writer = newClass("Writer")
        this.name = f.createEAttribute()
        this.name.setName("name")
        this.name.setEType(getEcorePackage().getEString())
        this.library.getEStructuralFeatures().add(this.name)
        const bookName = f.createEAttribute()
        bookName.setName("name")
        bookName.setEType(getEcorePackage().getEString())
        this.book.getEStructuralFeatures().add(bookName)
        const writerName = f.createEAttribute()
        writerName.setName("name")
        writerName.setEType(getEcorePackage().getEString())
        this.writer.getEStructuralFeatures().add(writerName)
        this.books = newReference(this.library, "books", this.book, true, true)
        this.writers = newReference(this.library, "writers", this.writer, true, true)
        this.author = newReference(this.book, "author", this.writer, false, false)
        this.readers = newReference(this.book, "readers", this.writer, true, false)
        this.read = newReference(this.writer, "read", this.book, true, false)
        this.readers.setEOpposite(this.read)
        this.read.setEOpposite(this.readers)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("file:///library.xml"))
    }

    decode(document: string, options?: Map<string, any>): EResource {
        const eResource = this.newResource()
        eResource.loadFromString(document, options)
        return eResource
    }

    create(eClass: EClass, name: string): EObject {
        const eObject = this.ePackage.getEFactoryInstance()!.create(eClass)
        eObject.eSet(eClass.getEStructuralFeatureFromName("name")!, name)
        return eObject
    }

    // the names of the objects of a list
    names(value: any): string[] {
        return (value as EList<EObject>).toArray().map((o) => o.eGet(o.eClass().getEStructuralFeatureFromName("name")!) as string)
    }
}

function messages(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
}

const modes: [string, Map<string, any> | undefined][] = [
    ["default", undefined],
    ["deferred", new Map([[XMLOptions.DEFERRED_REFERENCE_RESOLUTION, true]])]
]

describe("XMLDecoder stack", () => {
    // an encoded href whose type has an unknown prefix is reported, and does not pop the object
    // holding the attribute
    test("unknown prefix in an href", () => {
        const m = new Library()
        let r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l" author="unk:T other.xml#//x"/>`)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(r.eContents().size()).toBe(1)

        r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" author="unk:T other.xml#//x"/>
  <books name="b1"/>
  <writers name="w"/>
</lib:Library>`)
        expect(r.getErrors().size()).toBeGreaterThan(0)
        expect(r.eContents().size()).toBe(1)
        const library = r.eContents().get(0)
        expect(m.names(library.eGet(m.books))).toEqual(["b0", "b1"])
        expect(m.names(library.eGet(m.writers))).toEqual(["w"])
    })

    // an element whose xsi:type has an unknown prefix is reported and skipped: the siblings after
    // it are read in their place
    test("unknown xsi:type keeps the siblings", () => {
        const m = new Library()
        const r = m.decode(`<lib:Library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="l">
  <books name="b0"/>
  <books xsi:type="unk:Novel" name="b1"/>
  <books name="b2"/>
  <writers name="w"/>
</lib:Library>`)
        expect(messages(r).some((m) => m.includes("unk"))).toBe(true)
        expect(r.eContents().size()).toBe(1)
        const library = r.eContents().get(0)
        expect(m.names(library.eGet(m.books))).toEqual(["b0", "b2"])
        expect(m.names(library.eGet(m.writers))).toEqual(["w"])
    })

    // both sides of a many-to-many reference keep their order, with every reference resolved at the
    // end of the document too
    test.each(modes)("many-to-many, %s", (_, options) => {
        const m = new Library()
        const library = m.create(m.library, "l")
        const books = [0, 1, 2].map((i) => m.create(m.book, `b${i}`))
        const writers = [0, 1, 2].map((i) => m.create(m.writer, `w${i}`))
        const libraryBooks = library.eGet(m.books) as EList<EObject>
        const libraryWriters = library.eGet(m.writers) as EList<EObject>
        books.forEach((b) => libraryBooks.add(b))
        writers.forEach((w) => libraryWriters.add(w))
        const readers0 = books[0].eGet(m.readers) as EList<EObject>
        readers0.add(writers[2])
        readers0.add(writers[0])
        ;(books[1].eGet(m.readers) as EList<EObject>).add(writers[0])
        ;(books[2].eGet(m.readers) as EList<EObject>).add(writers[0])
        // w0.read is b0 b1 b2 now: reorder it, so that it is not the order of the books
        ;(writers[0].eGet(m.read) as EList<EObject>).moveTo(0, 2)
        expect(m.names(writers[0].eGet(m.read))).toEqual(["b1", "b2", "b0"])
        const eResource = m.newResource()
        eResource.eContents().add(library)
        const document = eResource.saveToString()

        const r = m.decode(document, options)
        expect(messages(r)).toEqual([])
        const decoded = r.eContents().get(0)
        const b = decoded.eGet(m.books) as EList<EObject>
        const w = decoded.eGet(m.writers) as EList<EObject>
        expect(m.names(b.get(0).eGet(m.readers))).toEqual(["w2", "w0"])
        expect(m.names(w.get(0).eGet(m.read))).toEqual(["b1", "b2", "b0"])
        expect(m.names(w.get(2).eGet(m.read))).toEqual(["b0"])
    })

    // a document naming one side of a many-to-many reference only is read: the other side is filled
    // by the opposite
    test.each(modes)("many-to-many, one side, %s", (_, options) => {
        const m = new Library()
        const r = m.decode(
            `<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" readers="//@writers.1 //@writers.0"/>
  <writers name="w0"/>
  <writers name="w1"/>
</lib:Library>`,
            options
        )
        expect(messages(r)).toEqual([])
        const decoded = r.eContents().get(0)
        const b0 = (decoded.eGet(m.books) as EList<EObject>).get(0)
        const w0 = (decoded.eGet(m.writers) as EList<EObject>).get(0)
        expect(m.names(b0.eGet(m.readers))).toEqual(["w1", "w0"])
        expect(m.names(w0.eGet(m.read))).toEqual(["b0"])
    })

    // a side naming more objects than the list holds is reported, instead of thrown
    test("many-to-many, invalid position", () => {
        const m = new Library()
        const r = m.decode(`<lib:Library xmlns:lib="http://lib" name="l">
  <books name="b0" readers="//@writers.0 //@writers.0 //@writers.0"/>
  <writers name="w0" read="//@books.0"/>
</lib:Library>`)
        expect(messages(r).some((m) => m.includes("Invalid position"))).toBe(true)
        expect(r.eContents().size()).toBe(1)
    })
})

// decodeObject returns the root with DEFERRED_ROOT_ATTACHMENT too, and resolves the fragment paths
// of the document in the tree of that root, which is in no resource: with the option the root was
// added to the resource, and every reference by fragment path was an unresolved reference, so the
// output of encodeObject of an object in no resource did not decode (soft.go audit F11).
describe("XMLDecoder decodeObject", () => {
    test.each([
        ["no option", undefined],
        ["deferred root attachment", new Map<string, any>([[XMLOptions.DEFERRED_ROOT_ATTACHMENT, true]])],
        ["deferred reference resolution", new Map<string, any>([[XMLOptions.DEFERRED_REFERENCE_RESOLUTION, true]])]
    ])("%s", (_, options) => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("p")
        p.setNsURI("urn:p")
        p.setNsPrefix("p")
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)

        const codec = new XMICodec()
        const result = codec.newEncoder(new EResourceSetImpl().createResource(new URI("file:///p.ecore"))).encodeObject(p)
        expect(result.isOk()).toBe(true)

        const eResource = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        const decoded = codec.newDecoder(eResource, options).decodeObject(result.unwrap())
        expect(decoded.isOk() ? "" : decoded.error.message).toBe("")
        const decodedPackage = decoded.unwrap() as EPackage
        expect(decodedPackage).toBeDefined()
        expect(decodedPackage.eResource()).toBeNull()
        expect(eResource.eContents().isEmpty()).toBeTruthy()
        const decodedA = decodedPackage.getEClassifier("A")
        expect(decodedA).not.toBeNull()
        expect((decodedPackage.getEClassifier("B") as EClass).getESuperTypes().toArray()).toEqual([decodedA])
    })
})

// a Node with an id, contained children and references refs to other nodes
function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("p")
    ePackage.setNsPrefix("p")
    ePackage.setNsURI("http://p")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const id = f.createEAttribute()
    id.setName("id")
    id.setEType(getEcorePackage().getEString())
    id.setID(true)
    node.getEStructuralFeatures().add(id)
    const newReference = (name: string, containment: boolean) => {
        const r = f.createEReference()
        r.setName(name)
        r.setEType(node)
        r.setContainment(containment)
        r.setUpperBound(-1)
        node.getEStructuralFeatures().add(r)
        return r
    }
    newReference("children", true)
    const refs = newReference("refs", false)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    return { rs, id, refs }
}

describe("references of a many-valued reference", () => {
    test("keep their order when some are forward references", () => {
        const { rs, id, refs } = newModel()
        // b is decoded before the references, c and d after them
        const xml =
            `<?xml version="1.0" encoding="UTF-8"?>` +
            `<p:Node xmlns:p="http://p" id="root">` +
            `<children id="b"/><children id="a" refs="c b d"/><children id="c"/><children id="d"/>` +
            `</p:Node>`
        const r = rs.createResource(new URI("refs.xml"))
        new XMLDecoder(r).decode(new TextEncoder().encode(xml))
        expect(r.getErrors().isEmpty()).toBeTruthy()
        const a = r.getEObject("a")!
        const ids = (a.eGet(refs) as EList<EObject>).toArray().map((o) => o.eGet(id))
        expect(ids).toEqual(["c", "b", "d"])
    })
})

describe("XML schema location", () => {
    // the xsi:schemaLocation of a document is recorded in its document root and written back, as EMF
    // does: a document that names the schema of its namespace keeps naming it
    test("the document root keeps xsi:schemaLocation", () => {
        const m = new DocumentRootModel()
        const document = `<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://lib schemas/1.0/lib.xsd" name="l"/>
`
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        const root = decodeDocument(eResource, document)
        expect((root.eGet(m.schemaLocation) as EMap<string, string>).getValue("http://lib")).toBe("schemas/1.0/lib.xsd")
        expect(encodeDocument(eResource)).toBe(document)
    })

    // a document that names no schema leaves the map unbuilt
    test("a document without schema leaves the map unset", () => {
        const m = new DocumentRootModel()
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        const root = decodeDocument(eResource, `<lib:library xmlns:lib="http://lib" name="l"/>`)
        expect(root.eIsSet(m.schemaLocation)).toBe(false)
    })

    // a document without namespace keeps its xsi:noNamespaceSchemaLocation, recorded in its document
    // root under "", and is written back without namespace
    test("a document without namespace keeps xsi:noNamespaceSchemaLocation", () => {
        const m = new DocumentRootModel(false)
        const document = `<?xml version="1.0" encoding="UTF-8"?>
<library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="schemas/1.0/lib.xsd" name="l">
  <books name="b"/>
</library>
`
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        const root = decodeDocument(eResource, document)
        expect((root.eGet(m.schemaLocation) as EMap<string, string>).getValue("")).toBe("schemas/1.0/lib.xsd")
        expect(encodeDocument(eResource)).toBe(document)
    })

    // a document of a package that is not qualified, and that names no schema without namespace,
    // keeps its namespace: the package is written qualified, as before
    test("an unqualified package of a document with namespace stays qualified", () => {
        const m = new DocumentRootModel(false)
        const document = `<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://lib schemas/1.0/lib.xsd" name="l"/>
`
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        decodeDocument(eResource, document)
        expect(encodeDocument(eResource)).toBe(document)
    })
})

describe("XMLDecoder suppressed document root", () => {
    // a root element of simple type is a value of the document root, which is kept when the
    // document root is suppressed: the decoder took the next object of the stack for the root
    // (soft.go audit F07)
    test("root element of simple type", () => {
        const m = new DocumentRootModel()
        const f = getEcoreFactory()
        const title = f.createEAttribute()
        title.setName("title")
        title.setEType(getEcorePackage().getEString())
        const eAnnotation = f.createEAnnotation()
        eAnnotation.setSource(extendedMetaDataURI)
        eAnnotation.getDetails().put("name", "title")
        eAnnotation.getDetails().put("namespace", "##targetNamespace")
        title.getEAnnotations().add(eAnnotation)
        m.documentRoot.getEStructuralFeatures().add(title)

        const eResource = m.newResourceSet().createResource(new URI("title.xml"))
        eResource.loadFromString(
            `<lib:title xmlns:lib="http://lib">hello</lib:title>`,
            options([[XMLOptions.SUPPRESS_DOCUMENT_ROOT, true]])
        )
        expect(
            eResource
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        expect(eResource.eContents().size()).toBe(1)
        const root = eResource.eContents().get(0)
        expect(root.eClass()).toBe(m.documentRoot)
        expect(root.eGet(title)).toBe("hello")
    })
})
