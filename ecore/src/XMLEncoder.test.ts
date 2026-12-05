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
    BasicEMap,
    EAttribute,
    EClass,
    EDataType,
    EDiagnosticImpl,
    EList,
    EMap,
    ENamedElement,
    EObject,
    EObjectInternal,
    EPackage,
    EReference,
    EResource,
    EResourceImpl,
    EResourceSetImpl,
    ExtendedMetaData,
    getEcoreFactory,
    getEcorePackage,
    IncrementalIDManager,
    invalidXMLCharacter,
    UNBOUNDED_MULTIPLICITY,
    URI,
    XMICodec,
    XMLCodec,
    XMLDecoder,
    XMLEncoder,
    XMLOptions,
    XMLString
} from "./internal.js"
import { createModel } from "./testing/CodecRegressions.js"
import { encoder, model } from "./testing/GoParityCodecs.js"
import { RobustnessModel } from "./testing/XMLEncoderRobustness.js"
import { decodeDocument, DocumentRootModel, encodeDocument, extendedMetaDataURI, options } from "./testing/XMLSchemaLocation.js"

describe("XMLEncoder", () => {
    test("prefix to namespace map", () => {
        const { resourceSet } = createModel()
        const eResource = resourceSet.createResource(new URI("a.xml"))
        const encoder = new XMLEncoder(eResource) as any
        const map = new BasicEMap<string, string>()
        map.put("x", "urn:x")
        map.put("y", "urn:x")
        encoder.setPrefixToNamespace(map)
        expect(encoder._uriToPrefixes.get("urn:x")).toEqual(["x", "y"])
    })
})

describe("XMLEncoder go parity", () => {
    test("white spaces of attribute values are escaped", () => {
        const m = model("http://p3")
        const o = m.p.getEFactoryInstance().create(m.c)
        o.eSet(m.s, "a\nb\tc\r<&>")
        const r = m.rs.createResource(new URI("file:///e.xml"))
        r.eContents().add(o)
        const str = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        expect(str).toContain(`s="a&#xA;b&#x9;c&#13;&lt;&amp;&gt;"`)

        const r2 = m.rs.createResource(new URI("file:///e2.xml"))
        new XMLDecoder(r2).decode(encoder.encode(str))
        expect(r2.eContents().get(0).eGet(m.s)).toBe("a\nb\tc\r<&>")
    })
})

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

function withKind(element: ENamedElement, kind: string, name?: string) {
    const annotation = getEcoreFactory().createEAnnotation()
    annotation.setSource("http:///org/eclipse/emf/ecore/util/ExtendedMetaData")
    annotation.getDetails().put("kind", kind)
    if (name) {
        annotation.getDetails().put("name", name)
    }
    element.getEAnnotations().add(annotation)
}

class KindsModel {
    ePackage: EPackage
    root: EClass
    target: EClass
    note: EClass
    ref: EReference
    refs: EReference
    children: EReference
    notes: EReference
    targetName: EAttribute
    noteText: EAttribute
    category: EAttribute

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("kinds")
        this.ePackage.setNsPrefix("kinds")
        this.ePackage.setNsURI("urn:kinds")
        const newClass = (name: string): EClass => {
            const c = f.createEClass()
            c.setName(name)
            this.ePackage.getEClassifiers().add(c)
            return c
        }
        const newAttribute = (owner: EClass, name: string): EAttribute => {
            const a = f.createEAttribute()
            a.setName(name)
            a.setEType(getEcorePackage().getEString())
            owner.getEStructuralFeatures().add(a)
            return a
        }
        const newReference = (owner: EClass, name: string, target: EClass, containment: boolean, many: boolean): EReference => {
            const r = f.createEReference()
            r.setName(name)
            r.setEType(target)
            r.setContainment(containment)
            if (many) {
                r.setUpperBound(UNBOUNDED_MULTIPLICITY)
            }
            owner.getEStructuralFeatures().add(r)
            return r
        }
        this.root = newClass("Root")
        this.target = newClass("Target")
        this.note = newClass("Note")
        this.targetName = newAttribute(this.target, "name")
        this.noteText = newAttribute(this.note, "text")
        withKind(this.noteText, "simple", ":0")
        this.category = newAttribute(this.root, "category")
        withKind(this.category, "element")
        this.ref = newReference(this.root, "ref", this.target, false, false)
        withKind(this.ref, "attribute")
        this.refs = newReference(this.root, "refs", this.target, false, true)
        withKind(this.refs, "attribute")
        this.children = newReference(this.root, "children", this.target, true, true)
        this.notes = newReference(this.root, "notes", this.note, true, true)
    }

    create(eClass: EClass): EObject {
        return this.ePackage.getEFactoryInstance().create(eClass)
    }

    save(root: EObject): string {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        const eResource = eResourceSet.createResource(new URI("root.xml"))
        eResource.eContents().add(root)
        const encoded = eResource.saveToString(new Map([[XMLOptions.EXTENDED_META_DATA, new ExtendedMetaData()]]))
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        return encoded
    }

    roundTrip(root: EObject): [string, EObject] {
        const encoded = this.save(root)
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        const eReloaded = eResourceSet.createResource(new URI("reloaded.xml"))
        eReloaded.loadFromString(encoded, new Map([[XMLOptions.EXTENDED_META_DATA, new ExtendedMetaData()]]))
        expect(eReloaded.getErrors().isEmpty()).toBeTruthy()
        expect(eReloaded.eContents().size()).toBe(1)
        return [encoded, eReloaded.eContents().get(0)]
    }
}

describe("XMLEncoder ExtendedMetaData kinds", () => {
    // a reference declared kind="attribute" is written as an attribute and read back as one
    test("attribute reference to another resource", () => {
        const m = new KindsModel()
        const proxy = (uri: string): EObject => {
            const o = m.create(m.target) as EObjectInternal
            o.eSetProxyURI(new URI(uri))
            return o
        }
        const root = m.create(m.root)
        root.eSet(m.ref, proxy("other.xml#//first"))
        const refs = root.eGet(m.refs) as EList<EObject>
        refs.add(proxy("other.xml#//first"))
        refs.add(proxy("other.xml#//second"))

        const [encoded, reloaded] = m.roundTrip(root)
        expect(encoded).toContain(' ref="other.xml#//first"')
        expect(encoded).toContain(' refs="other.xml#//first other.xml#//second"')
        expect(encoded).not.toContain("href=")
        expect((reloaded.eGetResolve(m.ref, false) as EObjectInternal).eProxyURI()!.toString()).toBe("other.xml#//first")
        expect((reloaded.eGetResolve(m.refs, false) as EList<EObject>).size()).toBe(2)
    })

    // a kind="attribute" reference to an object in no resource is a dangling reference, an error of
    // the save as EMF's handleDanglingHREF reports it: not an href element, nor an IDREF "#/-1",
    // which could not be read back (soft.go audit F10)
    test("attribute reference to a detached object", () => {
        const m = new KindsModel()
        const root = m.create(m.root)
        root.eSet(m.ref, m.create(m.target))
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(m.ePackage)
        const eResource = eResourceSet.createResource(new URI("root.xml"))
        eResource.eContents().add(root)
        const encoded = eResource.saveToString(new Map([[XMLOptions.EXTENDED_META_DATA, new ExtendedMetaData()]]))
        expect(eResource.getErrors().size()).toBe(1)
        expect(eResource.getErrors().get(0).message).toContain("not contained in a resource")
        expect(encoded).not.toContain(" ref=")
        expect(encoded).not.toContain("/-1")
        expect(encoded).not.toContain("href=")
    })

    // a kind="simple" attribute is the text of the element
    test("simple content is element text", () => {
        const m = new KindsModel()
        const root = m.create(m.root)
        const note = m.create(m.note)
        note.eSet(m.noteText, "en g/m3 & more")
        ;(root.eGet(m.notes) as EList<EObject>).add(note)

        const [encoded, reloaded] = m.roundTrip(root)
        expect(encoded).toContain(">en g/m3 &amp; more</notes>")
        expect((reloaded.eGet(m.notes) as EList<EObject>).get(0).eGet(m.noteText)).toBe("en g/m3 & more")
    })

    // a single attribute declared kind="element" is written as a child element
    test("element attribute is a child element", () => {
        const m = new KindsModel()
        const root = m.create(m.root)
        root.eSet(m.category, "ANT & co")

        const [encoded, reloaded] = m.roundTrip(root)
        expect(encoded).toContain("<category>ANT &amp; co</category>")
        expect(encoded).not.toContain(' category="')
        expect(reloaded.eGet(m.category)).toBe("ANT & co")
    })
})

describe("XMLEncoder root feature", () => {
    // the root element of an object whose class is in a cycle of first super types, an invalid
    // model, is searched in each class once
    test("super types cycle", () => {
        const m = new KindsModel()
        m.root.getESuperTypes().add(m.target)
        m.target.getESuperTypes().add(m.root)
        const encoded = m.save(m.create(m.root))
        expect(encoded).toContain("<kinds:Root")
    })
})

// encodeObject of an object in no resource writes the references to its own tree as if it were the
// root of the resource: they were written "#/-1", and the document did not load (soft.go #284,
// audit F06). soft.sync.go encodes a package outside of any resource that way.
describe("XMLEncoder encodeObject", () => {
    test("object in no resource", () => {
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
        const ref = f.createEReference()
        ref.setName("a")
        ref.setEType(a)
        b.getEStructuralFeatures().add(ref)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)
        expect(p.eResource()).toBeNull()

        const r = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        const result = new XMICodec().newEncoder(r).encodeObject(p)
        expect(result.isOk()).toBe(true)
        const document = new TextDecoder().decode(result.unwrap())
        expect(document).not.toContain("/-1")
        expect(document).toContain(`eSuperTypes="#//A"`)

        const decoded = new EResourceSetImpl().createResource(new URI("file:///decoded.ecore"))
        decoded.loadFromString(document)
        expect(
            decoded
                .getErrors()
                .toArray()
                .map((d) => d.message)
        ).toEqual([])
        const loaded = decoded.eContents().get(0) as EPackage
        const loadedA = loaded.getEClassifier("A") as EClass
        const loadedB = loaded.getEClassifier("B") as EClass
        expect(loadedB.getESuperTypes().toArray()).toEqual([loadedA])
        expect((loadedB.getEStructuralFeatures().get(0) as EReference).getEType()).toBe(loadedA)
    })

    // an object in a resource keeps the fragments of its resource
    test("object in a resource", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("p")
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        p.getEClassifiers().add(a)
        p.getEClassifiers().add(b)
        const r = new EResourceSetImpl().createResource(new URI("file:///p.ecore"))
        r.eContents().add(f.createEPackage())
        r.eContents().add(p)
        const result = new XMICodec().newEncoder(r).encodeObject(p)
        expect(new TextDecoder().decode(result.unwrap())).toContain(`eSuperTypes="#/1/A"`)
    })
})

function encode(eResource: EResource, options?: Map<string, any>) {
    return new XMLCodec().newEncoder(eResource, options).encode(eResource)
}

describe("XMLEncoder robustness", () => {
    // a carriage return of a text content is kept as a reference, a parser normalizing it
    test("carriage return in text content", () => {
        const xml = new XMLString()
        xml.startElement("test")
        xml.addContent("content", "a\r\nb")
        xml.endElement()
        expect(xml.toString()).toContain("<content>a&#13;\nb</content>")
    })

    // the errors a resource has before it is encoded, as the ones of its loading, do not fail the encoding
    test("errors of the resource before encoding", () => {
        const m = new RobustnessModel()
        const eResource = m.newResource()
        eResource.eContents().add(m.create(m.root))
        eResource.getErrors().add(new EDiagnosticImpl("an error of the loading", "robust.xml", 0, 0))
        const result = encode(eResource)
        expect(result.isOk()).toBeTruthy()
    })

    // an id is saved whatever its value, 0 included
    test("id 0 is saved", () => {
        const m = new RobustnessModel()
        const eResource = m.newResource()
        eResource.setObjectIDManager(new IncrementalIDManager())
        eResource.eContents().add(m.create(m.root))
        const result = encode(eResource, new Map([[XMLOptions.ID_ATTRIBUTE_NAME, "id"]]))
        expect(result.isOk()).toBeTruthy()
        expect(new TextDecoder().decode(result.unwrap())).toContain('<robust:Root xmlns:robust="urn:robust" id="0"/>')
    })

    // an object in no resource that the id manager gave no id, in a list of cross references, is a
    // dangling reference
    test("reference to an object without id", () => {
        const m = new RobustnessModel()
        const eResource = m.newResource()
        eResource.setObjectIDManager(new IncrementalIDManager())
        const root = m.create(m.root)
        eResource.eContents().add(root)
        const other = m.newResource()
        const crossed = m.create(m.item)
        other.eContents().add(crossed)
        const refs = root.eGet(m.refs) as EList<EObject>
        refs.add(crossed)
        refs.add(m.create(m.item))
        const result = encode(eResource)
        expect(result.isErr()).toBeTruthy()
        expect(result.isErr() && result.error.message).toContain("not contained in a resource")
    })

    // an object referenced by an IDREF and contained by no resource is reported, and not written as
    // "#/-1", which could not be read back (soft.go audit F10)
    test("idref to an object in no resource", () => {
        const m = new RobustnessModel()
        const eResource = m.newResource()
        const root = m.create(m.root)
        eResource.eContents().add(root)
        const dangling = m.create(m.item)
        root.eSet(m.ref, dangling)
        ;(root.eGet(m.refs) as EList<EObject>).add(dangling)
        const encoded = eResource.saveToString()
        expect(eResource.getErrors().size()).toBe(2)
        expect(eResource.getErrors().get(0).message).toContain("not contained in a resource")
        expect(encoded).not.toContain("/-1")
        expect(encoded).not.toContain("ref=")
        expect(encoded).not.toContain("refs=")
    })
})

// a dynamic model with single and many float attributes
class FloatModel {
    ePackage: EPackage
    sample: EClass
    d1: EAttribute
    d2: EAttribute
    d3: EAttribute
    f1: EAttribute
    finite: EAttribute
    label: EAttribute
    ds: EAttribute

    constructor() {
        const factory = getEcoreFactory()
        const ecorePackage = getEcorePackage()
        this.ePackage = factory.createEPackage()
        this.ePackage.setName("floats")
        this.ePackage.setNsPrefix("floats")
        this.ePackage.setNsURI("http://floats")
        this.sample = factory.createEClass()
        this.sample.setName("Sample")
        this.ePackage.getEClassifiers().add(this.sample)
        const newAttribute = (name: string, eType: EDataType): EAttribute => {
            const eAttribute = factory.createEAttribute()
            eAttribute.setName(name)
            eAttribute.setEType(eType)
            this.sample.getEStructuralFeatures().add(eAttribute)
            return eAttribute
        }
        this.d1 = newAttribute("d1", ecorePackage.getEDouble())
        this.d2 = newAttribute("d2", ecorePackage.getEDouble())
        this.d3 = newAttribute("d3", ecorePackage.getEDouble())
        this.f1 = newAttribute("f1", ecorePackage.getEFloat())
        this.finite = newAttribute("finite", ecorePackage.getEDouble())
        this.label = newAttribute("label", ecorePackage.getEString())
        this.ds = newAttribute("ds", ecorePackage.getEDouble())
        this.ds.setUpperBound(UNBOUNDED_MULTIPLICITY)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("floats.xml"))
    }

    load(document: string): EObject {
        const eResource = this.newResource()
        eResource.loadFromString(document)
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(eResource.eContents().size()).toBe(1)
        return eResource.eContents().get(0)
    }
}

describe("XML floats", () => {
    // the infinite and NaN numbers, single or many, double or float, are written in the XSD
    // lexical space (INF, -INF, NaN) and read back
    test("special floats are written in the XSD lexical space", () => {
        const m = new FloatModel()
        const sample = m.ePackage.getEFactoryInstance().create(m.sample)
        sample.eSet(m.d1, Infinity)
        sample.eSet(m.d2, -Infinity)
        sample.eSet(m.d3, NaN)
        sample.eSet(m.f1, Infinity)
        sample.eSet(m.finite, 1.5)
        sample.eSet(m.label, "Infinity")
        const ds = sample.eGet(m.ds) as EList<number>
        for (const value of [Infinity, -Infinity, NaN, 0, 2.5]) ds.add(value)
        const eResource = m.newResource()
        eResource.eContents().add(sample)

        const document = eResource.saveToString()
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(document).toContain(`d1="INF"`)
        expect(document).toContain(`d2="-INF"`)
        expect(document).toContain(`d3="NaN"`)
        expect(document).toContain(`f1="INF"`)
        expect(document).toContain(`finite="1.5"`)
        expect(document).toContain(`label="Infinity"`)
        expect(document).toContain("<ds>INF</ds>")
        expect(document).toContain("<ds>-INF</ds>")
        expect(document).toContain("<ds>NaN</ds>")
        expect(document).toContain("<ds>0</ds>")
        expect(document).toContain("<ds>2.5</ds>")

        const decoded = m.load(document)
        expect(decoded.eGet(m.d1)).toBe(Infinity)
        expect(decoded.eGet(m.d2)).toBe(-Infinity)
        expect(decoded.eGet(m.d3)).toBeNaN()
        expect(decoded.eGet(m.f1)).toBe(Infinity)
        expect(decoded.eGet(m.finite)).toBe(1.5)
        expect(decoded.eGet(m.label)).toBe("Infinity")
        expect((decoded.eGet(m.ds) as EList<number>).toArray()).toEqual([Infinity, -Infinity, NaN, 0, 2.5])
    })

    // documents written with the Go (+Inf, -Inf) or JavaScript (Infinity) forms are still read
    test("Go and JavaScript special floats are read", () => {
        const m = new FloatModel()
        const decoded = m.load(`<?xml version="1.0" encoding="UTF-8"?>
<floats:Sample xmlns:floats="http://floats" d1="+Inf" d2="-Inf" d3="NaN" f1="-Infinity" finite="Infinity"/>`)
        expect(decoded.eGet(m.d1)).toBe(Infinity)
        expect(decoded.eGet(m.d2)).toBe(-Infinity)
        expect(decoded.eGet(m.d3)).toBeNaN()
        expect(decoded.eGet(m.f1)).toBe(-Infinity)
        expect(decoded.eGet(m.finite)).toBe(Infinity)
    })
})

// a Node with the unsettable strings opt (of a default value) and num (without), and a list of strings strs
function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("nil")
    ePackage.setNsPrefix("nil")
    ePackage.setNsURI("http://nil")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const newAttribute = (name: string, type = getEcorePackage().getEString()) => {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(type)
        node.getEStructuralFeatures().add(a)
        return a
    }
    const opt = newAttribute("opt")
    opt.setUnsettable(true)
    opt.setDefaultValueLiteral("default")
    const num = newAttribute("num")
    num.setUnsettable(true)
    const strs = newAttribute("strs")
    strs.setUpperBound(-1)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    return { rs, node, opt, num, strs }
}

describe("an xml value set to nil", () => {
    test("is the only one to need the xsi namespace", () => {
        const { rs, node, opt } = newModel()
        const r = rs.createResource(new URI("nil.xml"))
        const o = node.getEPackage()!.getEFactoryInstance().create(node)
        o.eSet(opt, null)
        r.eContents().add(o)
        const xml = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        const r2 = rs.createResource(new URI("nil2.xml"))
        new XMLDecoder(r2).decode(new TextEncoder().encode(xml))
        expect(r2.getErrors().isEmpty()).toBeTruthy()
        expect(r2.eContents().get(0).eIsSet(opt)).toBeTruthy()
    })

    test("is saved with the xsi namespace and loaded back as null", () => {
        const { rs, node, opt, num, strs } = newModel()
        const r = rs.createResource(new URI("nil.xml"))
        const o = node.getEPackage()!.getEFactoryInstance().create(node)
        o.eSet(opt, null)
        o.eSet(num, null)
        const l = o.eGet(strs) as EList<string | null>
        l.add("a")
        l.add(null)
        r.eContents().add(o)

        const xml = new TextDecoder().decode(new XMLEncoder(r).encode(r).unwrap())
        expect(xml).toContain(`xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`)
        expect(xml).toContain(`<opt xsi:nil="true"/>`)

        const r2 = rs.createResource(new URI("nil2.xml"))
        new XMLDecoder(r2).decode(new TextEncoder().encode(xml))
        expect(r2.getErrors().isEmpty()).toBeTruthy()
        const o2 = r2.eContents().get(0)
        expect(o2.eIsSet(opt)).toBeTruthy()
        expect(o2.eGet(opt)).toBeNull()
        expect(o2.eIsSet(num)).toBeTruthy()
        expect(o2.eGet(num)).toBeNull()
        expect((o2.eGet(strs) as EList<string | null>).toArray()).toEqual(["a", null])
    })
})

// putInResource puts a package in a resource at uri, as a package loaded from a file
function putInResource(ePackage: EPackage, uri: string) {
    const eResource = new EResourceImpl()
    eResource.setURI(new URI(uri))
    eResource.eContents().add(ePackage)
}

describe("XML schema location", () => {
    // the SCHEMA_LOCATION option names the schemas of a document a save writes, over the ones its
    // document root records, and leaves the document root as it is
    test("the option names the schemas", () => {
        const m = new DocumentRootModel()
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        const root = decodeDocument(
            eResource,
            `<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://lib schemas/1.0/lib.xsd" name="l"/>
`
        )
        const locations = new Map([
            ["http://other", "other.xsd"],
            ["http://lib", "schemas/2.0/lib.xsd"]
        ])
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, locations]]))).toBe(
            `<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://lib schemas/2.0/lib.xsd http://other other.xsd" name="l"/>
`
        )
        // a record is read as a map
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, { "http://lib": "lib.xsd" }]]))).toContain(
            `xsi:schemaLocation="http://lib lib.xsd"`
        )
        // an empty option writes no schema; xmlns:xsi is still declared by the prefix map of the document
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, new Map()]]))).toBe(
            `<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" name="l"/>
`
        )
        expect((root.eGet(m.schemaLocation) as EMap<string, string>).getValue("http://lib")).toBe("schemas/1.0/lib.xsd")
    })

    // the SCHEMA_LOCATION option with a schema without namespace writes a document without namespace
    // from a document with one: its xsi:noNamespaceSchemaLocation, or none for an empty location
    test("the option names a schema without namespace", () => {
        const m = new DocumentRootModel(false)
        const eResource = m.newResourceSet().createResource(new URI("library.xml"))
        decodeDocument(eResource, `<lib:library xmlns:lib="http://lib" name="l"><books name="b"/></lib:library>`)
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, new Map([["", "lib.xsd"]])]]))).toBe(
            `<?xml version="1.0" encoding="UTF-8"?>
<library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="lib.xsd" name="l">
  <books name="b"/>
</library>
`
        )
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, new Map([["", ""]])]]))).toBe(
            `<?xml version="1.0" encoding="UTF-8"?>
<library name="l">
  <books name="b"/>
</library>
`
        )
    })

    // the SCHEMA_LOCATION option true writes the location of the packages of the document, as EMF:
    // the uri of the resource of a package, relative to the document, and none for a package without
    // resource or registered at its namespace
    test("the option true writes the location of the packages", () => {
        const m = new DocumentRootModel()
        const eResource = m.newResourceSet().createResource(new URI("file:///data/library.xml"))
        decodeDocument(eResource, `<lib:library xmlns:lib="http://lib" name="l"/>`)
        const declare = options([[XMLOptions.SCHEMA_LOCATION, true]])

        // a package without resource
        expect(encodeDocument(eResource, declare)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" name="l"/>
`)

        // a package loaded from a file
        putInResource(m.ePackage, "file:///data/schemas/lib.ecore")
        expect(encodeDocument(eResource, declare)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://lib schemas/lib.ecore" name="l"/>
`)
        // false writes none
        expect(encodeDocument(eResource, options([[XMLOptions.SCHEMA_LOCATION, false]]))).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" name="l"/>
`)

        // a package registered at its namespace, as a generated package is
        putInResource(m.ePackage, "http://lib")
        expect(encodeDocument(eResource, declare)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<lib:library xmlns:lib="http://lib" name="l"/>
`)
    })

    // the SCHEMA_LOCATION option true keeps the schemas a document names, and gives a location to the
    // schema without namespace it names without one
    test("the option true keeps the schemas of the document", () => {
        const m = new DocumentRootModel(false)
        putInResource(m.ePackage, "file:///data/schemas/lib.ecore")
        const eResource = m.newResourceSet().createResource(new URI("file:///data/library.xml"))
        const root = decodeDocument(
            eResource,
            `<library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="lib.xsd" name="l"/>`
        )
        const declare = options([[XMLOptions.SCHEMA_LOCATION, true]])
        expect(encodeDocument(eResource, declare)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="lib.xsd" name="l"/>
`)

        ;(root.eGet(m.schemaLocation) as EMap<string, string>).put("", "")
        expect(encodeDocument(eResource, declare)).toBe(`<?xml version="1.0" encoding="UTF-8"?>
<library xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="schemas/lib.ecore" name="l"/>
`)
    })
})

// newDocumentRootAttribute adds to the document root of m a string attribute with the extended
// metadata details
function newDocumentRootAttribute(m: DocumentRootModel, name: string, details: Record<string, string>): EAttribute {
    const f = getEcoreFactory()
    const eAttribute = f.createEAttribute()
    eAttribute.setName(name)
    eAttribute.setEType(getEcorePackage().getEString())
    const eAnnotation = f.createEAnnotation()
    eAnnotation.setSource(extendedMetaDataURI)
    for (const [key, value] of Object.entries(details)) {
        eAnnotation.getDetails().put(key, value)
    }
    eAttribute.getEAnnotations().add(eAnnotation)
    m.documentRoot.getEStructuralFeatures().add(eAttribute)
    return eAttribute
}

describe("XMLEncoder document root", () => {
    // a data type feature of a document root is a root element of simple type, whatever its kind but
    // attribute: it was written as an attribute of the nameless element of the document root
    // (soft.go e811f8f)
    test("a document root of simple type saves its root element", () => {
        const m = new DocumentRootModel()
        const title = newDocumentRootAttribute(m, "title", { name: "title", namespace: "##targetNamespace" })
        const root = m.ePackage.getEFactoryInstance().create(m.documentRoot)
        root.eSet(title, "hello")
        const eResource = m.newResourceSet().createResource(new URI("title.xml"))
        eResource.eContents().add(root)
        const document = encodeDocument(eResource)
        expect(document).toBe(`<?xml version="1.0" encoding="UTF-8"?>\n<lib:title xmlns:lib="http://lib">hello</lib:title>\n`)

        const decoded = decodeDocument(m.newResourceSet().createResource(new URI("title.xml")), document)
        expect(decoded.eGet(title)).toBe("hello")
    })

    // a document root without root element has no document to write: an error of the save, where
    // "/>" was written (soft.go e811f8f)
    test("a document root without root element writes no document", () => {
        const m = new DocumentRootModel()
        const root = m.ePackage.getEFactoryInstance().create(m.documentRoot)
        const eResource = m.newResourceSet().createResource(new URI("empty.xml"))
        eResource.eContents().add(root)
        const result = new XMLEncoder(eResource, options()).encode(eResource)
        expect(result.isErr()).toBeTruthy()
        expect(eResource.getErrors().get(0).message).toContain("no root element")
    })

    // a feature set to null and a kind="attribute" feature of a document root are no root element: a
    // null value writes nothing, and a global attribute is no element (soft.go dc8fa35)
    test("a document root without element value writes no document", () => {
        const m = new DocumentRootModel()
        const title = newDocumentRootAttribute(m, "title", { name: "title", namespace: "##targetNamespace" })
        title.setUnsettable(true)
        const lang = newDocumentRootAttribute(m, "lang", { name: "lang", kind: "attribute", namespace: "##targetNamespace" })
        const root = m.ePackage.getEFactoryInstance().create(m.documentRoot)
        root.eSet(title, null)
        root.eSet(lang, "fr")
        const eResource = m.newResourceSet().createResource(new URI("nil.xml"))
        eResource.eContents().add(root)
        const result = new XMLEncoder(eResource, options()).encode(eResource)
        expect(result.isErr()).toBeTruthy()
        expect(eResource.getErrors().get(0).message).toContain("no root element")
    })
})

// a containment too deep for the stack is an error of the save: it was a RangeError out of it
// (soft.ts audit B13)
describe("XMLEncoder deep containment", () => {
    function deepResource(depth: number) {
        const { resourceSet, nodeClass, children } = createModel()
        const factory = nodeClass.getEPackage()!.getEFactoryInstance()!
        let node = factory.create(nodeClass)
        const deepest = node
        for (let i = 1; i < depth; i++) {
            const parent = factory.create(nodeClass)
            ;(parent.eGet(children) as EList<EObject>).add(node)
            node = parent
        }
        const eResource = resourceSet.createResource(new URI("deep.xml"))
        eResource.eContents().add(node)
        return { eResource, root: node, deepest }
    }

    test("a resource", () => {
        const { eResource } = deepResource(20000)
        expect(eResource.saveToString()).toBe("")
        expect(eResource.getErrors().size()).toBe(1)
        expect(eResource.getErrors().get(0).message).toMatch(/too deep to be saved/)
    })

    test("an object", () => {
        const { eResource, root } = deepResource(20000)
        const r = new XMLEncoder(eResource).encodeObject(root)
        expect(r.isErr() && r.error.message).toMatch(/too deep to be saved/)
    })

    test("a shallower one saves", () => {
        const { eResource } = deepResource(100)
        expect(eResource.saveToString()).toContain("children")
        expect(eResource.getErrors().isEmpty()).toBe(true)
    })
})
