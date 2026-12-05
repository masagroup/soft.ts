// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import fs from "fs"
import id128 from "id128"
import { describe, expect, test } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { BinaryEncoder } from "./BinaryEncoder.js"
import {
    BinaryOptions,
    EAttribute,
    EClass,
    EDataType,
    EList,
    EObject,
    EObjectInternal,
    EPackage,
    EPackageRegistryImpl,
    EResource,
    EResourceImpl,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    IncrementalIDManager,
    URI,
    uriToFilePath,
    UUIDManager,
    XMIProcessor,
    XMLOptions,
    XMLProcessor
} from "./internal.js"
import { createModel } from "./testing/CodecRegressions.js"

function loadPackage(filename: string): EPackage {
    const xmiProcessor = new XMIProcessor()
    const uri = new URI("testdata/" + filename)
    const resource = xmiProcessor.loadSync(uri)
    expect(resource.isLoaded()).toBeTruthy()
    expect(resource.getErrors().isEmpty()).toBeTruthy()
    expect(resource.eContents().isEmpty()).toBeFalsy()
    return resource.eContents().get(0) as EPackage
}

describe("BinaryEncoder", () => {
    test("complex", () => {
        const ePackage = loadPackage("library.complex.ecore")
        expect(ePackage).not.toBeNull()
        const resourceURI = new URI("testdata/library.complex.xml")
        const expectedURI = new URI("testdata/library.complex.bin")
        const xmlProcessor = new XMLProcessor([ePackage])
        const eResource = xmlProcessor.loadSync(resourceURI)
        expect(eResource.isLoaded()).toBeTruthy()
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(eResource.eContents().isEmpty()).toBeFalsy()
        const e = new BinaryEncoder(eResource)
        const r = e.encode(eResource)
        expect(r.isOk()).toBeTruthy()
        const expected = fs.readFileSync(uriToFilePath(expectedURI)).toString()
        const result = Buffer.from(r.unwrap()).toString()
        expect(result).toBe(expected)
    })

    test("complexWithID", () => {
        const ePackage = loadPackage("library.complex.ecore")
        expect(ePackage).not.toBeNull()
        const resourceURI = new URI("testdata/library.complex.id.xml")
        const expectedURI = new URI("testdata/library.complex.id.bin")

        const eResource = new EResourceImpl()
        const idManager = new UUIDManager()
        eResource.setObjectIDManager(idManager)
        eResource.setURI(resourceURI)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getResources().add(eResource)
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        eResource.loadSync(new Map<string, any>([[XMLOptions.ID_ATTRIBUTE_NAME, "id"]]))
        expect(eResource.isLoaded()).toBeTruthy()
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(eResource.eContents().isEmpty()).toBeFalsy()

        const eDocumentRoot = eResource.eContents().get(0)
        expect(eDocumentRoot).not.toBeNull()
        expect(idManager.setID(eDocumentRoot, id128.Uuid4.fromCanonical("dc48710b-0e2e-419f-94fb-178c7fc1370b"))).toBeUndefined()

        const e = new BinaryEncoder(
            eResource,
            new Map<string, any>([
                [BinaryOptions.BINARY_OPTION_ID_ATTRIBUTE, true],
                [BinaryOptions.BINARY_OPTION_NAMESPACE_ATTRIBUTE, false]
            ])
        )
        const r = e.encode(eResource)
        expect(r.isOk()).toBeTruthy()
        const expected = fs.readFileSync(uriToFilePath(expectedURI)).toString()
        const result = Buffer.from(r.unwrap()).toString()
        expect(result).toBe(expected)
    })

    // The id 0 of an incremental id manager is an id like the others: it is encoded and decoded back.
    test("incrementalIDZero", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsURI("http://ids")
        ePackage.setEFactoryInstance(factory.createEFactory())
        const node = factory.createEClass()
        node.setName("Node")
        ePackage.getEClassifiers().add(node)
        const children = factory.createEReference()
        children.setName("children")
        children.setEType(node)
        children.setContainment(true)
        children.setUpperBound(-1)
        node.getEStructuralFeatures().add(children)

        const newResource = () => {
            const rs = new EResourceSetImpl()
            rs.getPackageRegistry().registerPackage(ePackage)
            const r = rs.createResource(new URI("ids.bin"))
            r.setObjectIDManager(new IncrementalIDManager())
            return r
        }
        const ids = (r: EResource) => [...r.eAllContents()].map((o) => r.getObjectIDManager()!.getID(o))

        const r = newResource()
        const root = ePackage.getEFactoryInstance().create(node)
        r.eContents().add(root)
        const l = root.eGet(children) as EList<EObject>
        l.add(ePackage.getEFactoryInstance().create(node))
        l.add(ePackage.getEFactoryInstance().create(node))
        expect(ids(r)).toEqual([0, 1, 2])

        const bytes = new BinaryEncoder(r, new Map<string, any>([[BinaryOptions.BINARY_OPTION_ID_ATTRIBUTE, true]])).encode(r)
        expect(bytes.isOk()).toBeTruthy()
        const r2 = newResource()
        expect(new BinaryDecoder(r2).decode(bytes.unwrap()).isOk()).toBeTruthy()
        expect(ids(r2)).toEqual([0, 1, 2])
    })

    // The objects of another resource, or contained by an object of another resource, are encoded
    // as proxies, with the URI of their resource: a package referencing the data types of Ecore, or
    // a class of another package, decodes back to them.
    test("referencesToOtherResources", () => {
        const factory = getEcoreFactory()
        const base = factory.createEPackage()
        base.setName("base")
        base.setNsURI("http://example.com/base")
        const named = factory.createEClass()
        named.setName("Named")
        base.getEClassifiers().add(named)
        const baseResource = new EResourceImpl()
        baseResource.setURI(new URI(base.getNsURI()))
        baseResource.eContents().add(base)

        const derived = factory.createEPackage()
        derived.setName("derived")
        derived.setNsURI("http://example.com/derived")
        const item = factory.createEClass()
        item.setName("Item")
        item.getESuperTypes().add(named)
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        item.getEStructuralFeatures().add(name)
        derived.getEClassifiers().add(item)
        const derivedResource = new EResourceImpl()
        derivedResource.setURI(new URI(derived.getNsURI()))

        const decode = (bytes: Uint8Array, alone: boolean): EPackage => {
            const rs = new EResourceSetImpl()
            const registry = new EPackageRegistryImpl()
            registry.registerPackage(getEcorePackage())
            registry.registerPackage(base)
            rs.setPackageRegistry(registry)
            const resource: EResource = rs.createResource(new URI(derived.getNsURI()))
            const decoder = new BinaryDecoder(resource)
            if (alone) {
                const r = decoder.decodeObject(bytes)
                expect(r.isOk()).toBeTruthy()
                resource.eContents().add(r.unwrap())
            } else {
                expect(decoder.decode(bytes).isOk()).toBeTruthy()
            }
            return resource.eContents().get(0) as EPackage
        }
        const check = (decoded: EPackage) => {
            const decodedItem = decoded.getEClassifier("Item") as EClass
            expect(decodedItem.getESuperTypes().get(0)).toBe(named)
            const decodedName = decodedItem.getEStructuralFeatureFromName("name") as EAttribute
            expect(decodedName.getEType()).toBe(getEcorePackage().getEString())
        }

        // The package alone, outside of its resource.
        const alone = new BinaryEncoder(derivedResource).encodeObject(derived)
        expect(alone.isOk()).toBeTruthy()
        check(decode(alone.unwrap(), true))

        // The resource of the package.
        derivedResource.eContents().add(derived)
        const whole = new BinaryEncoder(derivedResource).encode(derivedResource)
        expect(whole.isOk()).toBeTruthy()
        check(decode(whole.unwrap(), false))
    })
})

describe("BinaryEncoder", () => {
    test("encodeObject encodes references outside the object as proxies", () => {
        const { resourceSet, nodeClass, ePackage, children, ref, name } = createModel()
        const eResource = resourceSet.createResource(new URI("file:///a.bin"))
        const factory = ePackage.getEFactoryInstance()
        const root = factory.create(nodeClass)
        const a = factory.create(nodeClass)
        const b = factory.create(nodeClass)
        b.eSet(name, "b")
        const rootChildren = root.eGet(children) as EList<EObject>
        rootChildren.add(a)
        rootChildren.add(b)
        a.eSet(ref, b)
        eResource.eContents().add(root)

        const result = new BinaryEncoder(eResource).encodeObject(a)
        expect(result.isOk()).toBeTruthy()

        const eDecodedResource = resourceSet.createResource(new URI("file:///a2.bin"))
        const decoded = new BinaryDecoder(eDecodedResource).decodeObject(result.unwrap())
        expect(decoded.isOk()).toBeTruthy()
        const eRef = decoded.unwrap().eGet(ref) as EObjectInternal
        expect(eRef.eIsProxy()).toBeTruthy()
        expect(eRef.eProxyURI()!.fragment).toBe("//@children.1")
    })

    test("namespace attribute", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ns")
        ePackage.setNsPrefix("ns")
        ePackage.setNsURI("urn:codec-regressions-ns")
        const eClass = factory.createEClass()
        eClass.setName("Root")
        ePackage.getEClassifiers().add(eClass)
        const prefixes = factory.createEAttribute()
        prefixes.setName("prefixes")
        prefixes.setEType(getEcorePackage().getEString())
        prefixes.setTransient(true)
        const annotation = factory.createEAnnotation()
        annotation.setSource("http:///org/eclipse/emf/ecore/util/ExtendedMetaData")
        annotation.getDetails().put("name", "xmlns:prefix")
        prefixes.getEAnnotations().add(annotation)
        eClass.getEStructuralFeatures().add(prefixes)

        const resourceSet = new EResourceSetImpl()
        resourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = resourceSet.createResource(new URI("file:///a.bin"))
        const eObject = ePackage.getEFactoryInstance().create(eClass)
        eObject.eSet(prefixes, "value")
        eResource.eContents().add(eObject)

        const encode = (options: Map<string, any>) =>
            Buffer.from(new BinaryEncoder(eResource, options).encode(eResource).unwrap()).toString()
        expect(encode(new Map())).toContain("prefixes")
        expect(encode(new Map([[BinaryOptions.BINARY_OPTION_NAMESPACE_ATTRIBUTE, true]]))).toContain("prefixes")
        expect(encode(new Map([[BinaryOptions.BINARY_OPTION_NAMESPACE_ATTRIBUTE, false]]))).not.toContain("prefixes")
        expect(encode(null!)).not.toContain("prefixes")
    })
})

describe("BinaryEncoder package growth", () => {
    // each class added to a package after the encoder wrote a first class of that package gets its own
    // id, decoded as that class by the decoder of the first encoding: they all got the id -1
    // (soft.go d264f05)
    test("a class added to a package after its first encoding gets its own id", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        ePackage.setName("growing")
        ePackage.setNsURI("http://growing")
        ePackage.setEFactoryInstance(f.createEFactory())
        const newClass = (name: string): EClass => {
            const eClass = f.createEClass()
            eClass.setName(name)
            ePackage.getEClassifiers().add(eClass)
            return eClass
        }
        const eClassA = newClass("A")
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = eResourceSet.createResource(new URI("file:///growing.bin"))

        const encoder = new BinaryEncoder(eResource)
        const bytesA = encoder.encodeObject(ePackage.getEFactoryInstance().create(eClassA)).unwrap()
        const eClassB = newClass("B")
        const eClassC = newClass("C")
        const bytesB = encoder.encodeObject(ePackage.getEFactoryInstance().create(eClassB)).unwrap()
        const bytesC = encoder.encodeObject(ePackage.getEFactoryInstance().create(eClassC)).unwrap()

        const decoder = new BinaryDecoder(eResource)
        expect(decoder.decodeObject(bytesA).unwrap().eClass()).toBe(eClassA)
        expect(decoder.decodeObject(bytesB).unwrap().eClass()).toBe(eClassB)
        expect(decoder.decodeObject(bytesC).unwrap().eClass()).toBe(eClassC)
    })
})

describe("BinaryEncoder null values", () => {
    // a set string, byte array or data feature may be null, for an unsettable feature or one with a
    // default: the encoding failed on it (soft.ts audit C03)
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("nulls")
    ePackage.setNsURI("http://nulls")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("A")
    ePackage.getEClassifiers().add(eClass)
    const custom = f.createEDataType()
    custom.setName("Custom")
    custom.setInstanceTypeName("custom")
    ePackage.getEClassifiers().add(custom)
    const newAttribute = (name: string, type: any, configure: (a: EAttribute) => void): EAttribute => {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(type)
        configure(a)
        eClass.getEStructuralFeatures().add(a)
        return a
    }
    const ecore = getEcorePackage()
    const uStr = newAttribute("uStr", ecore.getEString(), (a) => a.setUnsettable(true))
    const uBytes = newAttribute("uBytes", ecore.getEByteArray(), (a) => a.setUnsettable(true))
    const uData = newAttribute("uData", custom, (a) => a.setUnsettable(true))
    const strDefault = newAttribute("strDefault", ecore.getEString(), (a) => a.setDefaultValueLiteral("dflt"))

    test.each([
        ["an unsettable string", uStr],
        ["an unsettable byte array", uBytes],
        ["an unsettable data value", uData],
        ["a string with a default", strDefault]
    ])("%s set to null", (_, feature) => {
        const resourceSet = new EResourceSetImpl()
        resourceSet.getPackageRegistry().registerPackage(ePackage)
        const eResource = resourceSet.createResource(new URI("file:///nulls.bin"))
        const eObject = ePackage.getEFactoryInstance().create(eClass)
        eObject.eSet(feature, null)
        expect(eObject.eIsSet(feature)).toBeTruthy()
        eResource.eContents().add(eObject)

        const encoded = new BinaryEncoder(eResource).encode(eResource)
        expect(encoded.isOk()).toBeTruthy()

        const eDecodedResource = resourceSet.createResource(new URI("file:///nulls2.bin"))
        const decoded = new BinaryDecoder(eDecodedResource).decode(encoded.unwrap())
        expect(decoded.isOk()).toBeTruthy()
        const eDecoded = eDecodedResource.eContents().get(0)
        expect(eDecoded.eIsSet(feature)).toBeTruthy()
        expect(eDecoded.eGet(feature)).toBeNull()
    })
})

// values the msgpack layer changed silently: a byte out of range and an invalid date are errors of the
// save, a lone surrogate is U+FFFD, a double -0 keeps its sign (soft.ts audit C14)
describe("BinaryEncoder values", () => {
    function newModel() {
        const factory = getEcoreFactory()
        const ecore = getEcorePackage()
        const ePackage = factory.createEPackage()
        ePackage.setName("values")
        ePackage.setNsURI("urn:values")
        ePackage.setNsPrefix("values")
        const eClass = factory.createEClass()
        eClass.setName("Values")
        ePackage.getEClassifiers().add(eClass)
        const attribute = (name: string, type: EDataType) => {
            const a = factory.createEAttribute()
            a.setName(name)
            a.setEType(type)
            eClass.getEStructuralFeatures().add(a)
            return a
        }
        const unsettable = (a: EAttribute) => {
            a.setUnsettable(true)
            return a
        }
        const features = {
            b: attribute("b", ecore.getEByte()),
            d: attribute("d", ecore.getEDate()),
            // unsettable: a -0 is set, where it equals the default 0 of a plain attribute
            x: unsettable(attribute("x", ecore.getEDouble())),
            i: attribute("i", ecore.getEInt()),
            s: attribute("s", ecore.getEString())
        }
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        return { rs, ePackage, eClass, features }
    }

    // saves an object with the value of feature, and reads it back, or returns the save error
    function roundTrip(name: "b" | "d" | "x" | "i" | "s", value: any): { value?: any; error?: string } {
        const { rs, ePackage, eClass, features } = newModel()
        const o = ePackage.getEFactoryInstance()!.create(eClass)
        o.eSet(features[name], value)
        const saved = rs.createResource(new URI("a.bin"))
        saved.eContents().add(o)
        const bytes = saved.saveToBuffer()
        if (!bytes) {
            return { error: saved.getErrors().get(0).message }
        }
        const loaded = rs.createResource(new URI("b.bin"))
        loaded.loadFromBuffer(bytes)
        expect(loaded.getErrors().isEmpty()).toBe(true)
        return { value: loaded.eContents().get(0).eGet(features[name]) }
    }

    test("a byte", () => {
        expect(roundTrip("b", 255).value).toBe(255)
        expect(roundTrip("b", 300).error).toMatch(/byte 300 out of the 0\.\.255 range/)
        expect(roundTrip("b", -1).error).toMatch(/byte -1/)
        expect(roundTrip("b", 1.5).error).toMatch(/byte 1\.5/)
    })

    test("a date", () => {
        const date = new Date(Date.UTC(2026, 11, 5, 10, 30))
        expect(roundTrip("d", date).value).toEqual(date)
        expect(roundTrip("d", new Date(NaN)).error).toMatch(/invalid date/)
    })

    test("a lone surrogate", () => {
        expect(roundTrip("s", "a\ud800b").value).toBe("a�b")
        expect(roundTrip("s", "\udc00").value).toBe("�")
        // a pair is kept, and a long string reads the same as a short one
        expect(roundTrip("s", "😀").value).toBe("😀")
        expect(roundTrip("s", "\ud800".repeat(300)).value).toBe("�".repeat(300))
    })

    test("-0", () => {
        expect(Object.is(roundTrip("x", -0).value, -0)).toBe(true)
        expect(roundTrip("x", 1.5).value).toBe(1.5)
        // an integer stays an integer
        expect(Object.is(roundTrip("i", -0).value, 0)).toBe(true)
    })
})
