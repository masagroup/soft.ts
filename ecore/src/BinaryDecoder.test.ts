// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import id128 from "id128"
import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import {
    BinaryOptions,
    EAttribute,
    EClass,
    EClassifier,
    EcoreConstants,
    EDiagnostic,
    EList,
    EObject,
    EPackage,
    EReference,
    EResource,
    EResourceImpl,
    EResourceSet,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    IncrementalIDManager,
    UNBOUNDED_MULTIPLICITY,
    URI,
    uriToFilePath,
    UUIDManager,
    XMIProcessor
} from "./internal.js"
import fs from "fs"
import { Decoder } from "./msgpack/Decoder.js"
import { Encoder } from "./msgpack/Encoder.js"
import { decodeULIDExtension } from "./msgpack/ULID.js"
import { decodeUUIDExtension } from "./msgpack/UUID.js"
import * as Types from "./msgpack/Types.js"
import { BinaryEncoder } from "./BinaryEncoder.js"
import { createModel, streamOf } from "./testing/CodecRegressions.js"
import { model } from "./testing/GoParityCodecs.js"

function loadPackage(filename: string): EPackage {
    const xmiProcessor = new XMIProcessor()
    const uri = new URI("testdata/" + filename)
    const resource = xmiProcessor.loadSync(uri)
    expect(resource.isLoaded()).toBeTruthy()
    expect(resource.getErrors().isEmpty()).toBeTruthy()
    expect(resource.eContents().isEmpty()).toBeFalsy()
    return resource.eContents().get(0) as EPackage
}

describe("BinaryDecoder", () => {
    describe("complex", () => {
        // package
        const ePackage = loadPackage("library.complex.ecore")
        expect(ePackage).not.toBeNull()
        const resourceURI = new URI("testdata/library.complex.bin")

        // context
        const eResource = new EResourceImpl()
        eResource.setURI(resourceURI)
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getResources().add(eResource)
        eResourceSet.getPackageRegistry().registerPackage(ePackage)

        // retrieve document root class , library class & library name attribute
        const eDocumentRootClass = ePackage.getEClassifier("DocumentRoot") as EClass
        expect(eDocumentRootClass).not.toBeNull()
        const eDocumentRootLibraryFeature = eDocumentRootClass.getEStructuralFeatureFromName("library") as EReference
        expect(eDocumentRootLibraryFeature).not.toBeNull()
        const eLibraryClass = ePackage.getEClassifier("Library") as EClass
        expect(eLibraryClass).not.toBeNull()
        const eLibraryNameAttribute = eLibraryClass.getEStructuralFeatureFromName("name") as EAttribute
        expect(eLibraryNameAttribute).not.toBeNull()

        const decoder = new BinaryDecoder(eResource, null!)
        let resource: EResource | null = null

        afterEach(() => {
            expect(resource).toEqual(eResource)

            // check library name
            const eDocumentRoot = resource!.eContents().get(0)
            expect(eDocumentRoot).not.toBeNull()
            const eLibrary = eDocumentRoot.eGet(eDocumentRootLibraryFeature) as EObject
            expect(eLibrary).not.toBeNull()
            expect(eLibrary.eGet(eLibraryNameAttribute)).toBe("My Library")

            // book class and attributes
            const eLibraryBooksRefeference = eLibraryClass.getEStructuralFeatureFromName("books") as EReference
            expect(eLibraryBooksRefeference).not.toBeNull()
            const eBookClass = ePackage.getEClassifier("Book") as EClass
            expect(eBookClass).not.toBeNull()
            const eBookTitleAttribute = eBookClass.getEStructuralFeatureFromName("title") as EAttribute
            expect(eBookTitleAttribute).not.toBeNull()
            const eBookDateAttribute = eBookClass.getEStructuralFeatureFromName("publicationDate") as EAttribute
            expect(eBookDateAttribute).not.toBeNull()
            const eBookCategoryAttribute = eBookClass.getEStructuralFeatureFromName("category") as EAttribute
            expect(eBookCategoryAttribute).not.toBeNull()
            const eBookAuthorReference = eBookClass.getEStructuralFeatureFromName("author") as EAttribute
            expect(eBookAuthorReference).not.toBeNull()

            // retrive book
            const eBooks = eLibrary.eGet(eLibraryBooksRefeference) as EList<EObject>
            expect(eBooks).not.toBeNull()
            const eBook = eBooks.get(0)
            expect(eBook).not.toBeNull()

            // check book name
            expect(eBook.eGet(eBookTitleAttribute)).toBe("Title 0")

            // check book date
            const date = eBook.eGet(eBookDateAttribute) as Date
            expect(date).not.toBeNull()
            expect(date).toEqual(new Date("2015-09-06 04:24:46 +0000 UTC"))

            // check book category
            const category = eBook.eGet(eBookCategoryAttribute)
            expect(category).toBe(2)

            // check author
            const author = eBook.eGet(eBookAuthorReference) as EObject
            expect(author).not.toBeNull()

            const eWriterClass = ePackage.getEClassifier("Writer") as EClass
            expect(eWriterClass).not.toBeNull()
            const eWriterNameAttribute = eWriterClass.getEStructuralFeatureFromName("firstName") as EAttribute
            expect(eWriterNameAttribute).not.toBeNull()
            expect(author.eGet(eWriterNameAttribute)).toBe("First Name 0")
        })

        test("decode", () => {
            const path = uriToFilePath(resourceURI)
            const s = fs.readFileSync(path)
            const result = decoder.decode(s)
            expect(result.isOk()).toBeTruthy()
            resource = result.unwrap()
        })

        test("decodeAsync", async () => {
            const path = uriToFilePath(resourceURI)
            const stream = fs.createReadStream(path)
            resource = await decoder.decodeAsync(stream)
        })
    })

    describe("complex.id", () => {
        const resourceURI = new URI("testdata/library.complex.id.bin")
        const ePackage = loadPackage("library.complex.ecore")
        expect(ePackage).not.toBeNull()

        // retrieve document root class , library class & library name attribute
        const eDocumentRootClass = ePackage.getEClassifier("DocumentRoot") as EClass
        expect(eDocumentRootClass).not.toBeNull()
        const eDocumentRootLibraryFeature = eDocumentRootClass.getEStructuralFeatureFromName("library") as EReference
        expect(eDocumentRootLibraryFeature).not.toBeNull()

        const eResource = new EResourceImpl()
        const idManager = new UUIDManager()
        eResource.setObjectIDManager(idManager)
        eResource.setURI(resourceURI)

        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getResources().add(eResource)
        eResourceSet.getPackageRegistry().registerPackage(ePackage)

        const decoder = new BinaryDecoder(eResource, null!)
        let resource: EResource | null = null

        afterEach(() => {
            expect(resource).toEqual(eResource)
            // check ids for document root and library
            const eDocumentRoot = resource!.eContents().get(0)
            expect(eDocumentRoot).not.toBeNull()

            const eLibrary = eDocumentRoot.eGet(eDocumentRootLibraryFeature) as EObject
            expect(eLibrary).not.toBeNull()
            const expectedUUID = id128.Uuid4.fromCanonical("75aa92db-b419-4259-93c4-0e542d33aa35")
            const receivedUUID = idManager.getID(eLibrary)
            expect(expectedUUID.equal(receivedUUID)).toBeTruthy()
        })

        // each test decodes into the resource emptied: the decoder decodes each resource from
        // scratch, a second decoding of the file gave new objects of the same ids
        beforeEach(() => {
            eResource.eContents().clear()
        })

        test("decode", () => {
            const path = uriToFilePath(resourceURI)
            const s = fs.readFileSync(path)
            const result = decoder.decode(s)
            expect(result.isOk()).toBeTruthy()
            resource = result.unwrap()
        })

        test("decodeAsync", async () => {
            const path = uriToFilePath(resourceURI)
            const stream = fs.createReadStream(path)
            resource = await decoder.decodeAsync(stream)
        })
    })
})

const binarySignature = Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10])

// encode returns the signature and the version of a binary resource followed by the given values
function encode(values: unknown[]): Uint8Array {
    const e = new Encoder()
    e.encodeBinary(binarySignature)
    e.encodeNumber(0)
    for (const value of values) {
        e.encode(value)
    }
    return e.bytes()
}

// a resource set whose package registry has the chain package: a Node contains its child Node
function newChainResourceSet(): EResourceSetImpl {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("chain")
    ePackage.setNsURI("http://chain")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("Node")
    ePackage.getEClassifiers().add(eClass)
    const eReference = f.createEReference()
    eReference.setName("child")
    eReference.setContainment(true)
    eReference.setEType(eClass)
    eClass.getEStructuralFeatures().add(eReference)
    const eResourceSet = new EResourceSetImpl()
    eResourceSet.getPackageRegistry().registerPackage(ePackage)
    return eResourceSet
}

// the bytes the encoder writes for a chain of depth nodes, each one containing the next
function newChain(depth: number): Uint8Array {
    // the first object: id, package (id, ns uri, uri id, uri, fragment), class (id, name)
    const values: unknown[] = [1, 0, 0, "http://chain", 0, "", "//", 0, "Node"]
    for (let i = 1; i < depth; i++) {
        // the child feature (id + 1, name the first time), then the child: id, package id, class id
        values.push(1)
        if (i == 1) {
            values.push("child")
        }
        values.push(i, 0, 0)
    }
    // the end of the features of every object
    for (let i = 0; i < depth; i++) {
        values.push(0)
    }
    return encode(values)
}

// decodeErrors decodes data in a new resource and returns the messages of its errors
function decodeErrors(data: Uint8Array, options?: Map<string, any>, eResourceSet = new EResourceSetImpl()): string[] {
    const eResource = eResourceSet.createResource(new URI("file:///bounds.bin"))
    new BinaryDecoder(eResource, options).decode(data)
    return eResource
        .getErrors()
        .toArray()
        .map((d: EDiagnostic) => d.message)
}

describe("BinaryDecoder bounds", () => {
    // a few bytes announcing 2^31 objects are refused before reading them
    test("hugeSize", () => {
        const errors = decodeErrors(encode([2 ** 31]))
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain(`invalid size ${2 ** 31}`)
    })

    test("negativeSize", () => {
        const errors = decodeErrors(encode([-5]))
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain("invalid size -5")
    })

    test("fractionalSize", () => {
        const errors = decodeErrors(encode([1.5]))
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain("invalid size 1.5")
    })

    // a string longer than the input is refused instead of being cut at its end
    test("stringLength", () => {
        // str8 announcing 255 bytes, followed by 2
        const data = Uint8Array.from([Types.Str8, 0xff, 0x61, 0x62])
        expect(() => new Decoder(data).decodeString()).toThrow(/only 2 bytes left/)
    })

    test("bytesLength", () => {
        const data = Uint8Array.from([Types.Bin32, 0x7f, 0xff, 0xff, 0xff, 1, 2])
        expect(() => new Decoder(data).decodeBinary()).toThrow(/only 2 bytes left/)
    })

    test("extensionLength", () => {
        const data = Uint8Array.from([Types.Ext32, 0xff, 0xff, 0xff, 0xf0, 1, 2, 3])
        expect(() => new Decoder(data).decode()).toThrow(/only 2 bytes left/)
    })

    // an object id is a scalar or an extension: an array is refused
    test("objectIDArray", () => {
        const data = Uint8Array.from([Types.Array32, 0x7f, 0xff, 0xff, 0xff])
        expect(() => new Decoder(data).decode()).toThrow()
    })

    // the uuid and ulid extensions have 16 bytes
    test("uuidAndUlidLength", () => {
        expect(() => decodeUUIDExtension(new Uint8Array(8))).toThrow("invalid uuid length 8")
        expect(() => decodeULIDExtension(new Uint8Array(17))).toThrow("invalid ulid length 17")
    })

    test("chain", () => {
        const eResourceSet = newChainResourceSet()
        const eResource = eResourceSet.createResource(new URI("file:///chain.bin"))
        new BinaryDecoder(eResource).decode(newChain(3))
        expect(eResource.getErrors().size()).toBe(0)
        const root = eResource.eContents().get(0)
        const child = root.eGet(root.eClass().getEStructuralFeatureFromName("child")!)
        expect(child).not.toBeNull()
        expect(child.eGet(root.eClass().getEStructuralFeatureFromName("child"))).not.toBeNull()
    })

    test("maxDepthOption", () => {
        const data = newChain(10)
        const options = (maxDepth: number) => new Map<string, any>([[BinaryOptions.BINARY_OPTION_MAX_DEPTH, maxDepth]])
        expect(decodeErrors(data, options(10), newChainResourceSet())).toHaveLength(0)
        const errors = decodeErrors(data, options(9), newChainResourceSet())
        expect(errors).toHaveLength(1)
        expect(errors[0]).toContain("nested deeper than 9 objects")
    })

    // a nesting deeper than the default maximum, or than the stack, is an error of the resource
    test("defaultMaxDepth", () => {
        const errors = decodeErrors(newChain(BinaryOptions.BINARY_DEFAULT_MAX_DEPTH + 1), undefined, newChainResourceSet())
        expect(errors).toHaveLength(1)
    })
})

// a package found by fuzzing soft.sync.go: its class Item is among its own super types
const superTypesCycleInput = Uint8Array.from(
    Buffer.from(
        "\xc4\b\x89emf\n\r\x1a\n\x00\x00\x00\xd9%http://www.eclipse.org/emf/2002/Ecore\x00\xd9%http://www.eclipse.org/emf/2002/Ecore\xa1/\x00\xa8EPackage\x02\xa4name\xa7derived\x03\xa5nsURI\xbahttp://example.com/derived\x04\xa8nsPrefix\xa7derived\x06\xaceClassifiers\x01\x01\x00\x01\xa6EClass\x02\xa4name\xa4Item\x0e\xabeSuperTypes\x01\x01\x00\x00\x10\x00e\xa7//Named\xe6\x00\x07\xaceSubPackages\x01\x00\x00\x02\xa3sub\x03\xbehttp://example.com/derived/sub\x06\x01\x04\x00\x01\x02\xa4Part\x00\x00\xf4",
        "latin1"
    )
)

// encodeSuperTypes encodes a package of the classes a, b and c, with the super types given by their
// indices: its resource, and the package alone
function encodeSuperTypes(superTypes: Map<number, number[]>): [Uint8Array, Uint8Array] {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("cycle")
    ePackage.setNsURI("http://example.com/cycle")
    const classes: EClass[] = []
    for (const name of ["a", "b", "c"]) {
        const eClass = f.createEClass()
        eClass.setName(name)
        const eAttribute = f.createEAttribute()
        eAttribute.setName(name + "Attribute")
        eAttribute.setEType(getEcorePackage().getEString())
        eClass.getEStructuralFeatures().add(eAttribute)
        ePackage.getEClassifiers().add(eClass)
        classes.push(eClass)
    }
    for (const [i, supers] of superTypes) {
        for (const j of supers) {
            classes[i].getESuperTypes().add(classes[j])
        }
    }
    const eResource = new EResourceSetImpl().createResource(new URI("file:///cycle.ecore"))
    eResource.eContents().add(ePackage)
    const result = new BinaryEncoder(eResource).encode(eResource)
    expect(result.isOk(), result.isErr() ? result.error.message : "").toBeTruthy()
    const objectResult = new BinaryEncoder(eResource).encodeObject(ePackage)
    expect(objectResult.isOk(), objectResult.isErr() ? objectResult.error.message : "").toBeTruthy()
    return [result.unwrap(), objectResult.unwrap()]
}

async function* stream(data: Uint8Array): AsyncIterable<Uint8Array> {
    yield data
}

function errors(eResource: { getErrors(): { toArray(): EDiagnostic[] } }): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d) => d.message)
}

describe("BinaryDecoder super types cycle", () => {
    test("fuzzed", () => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///cycle.bin"))
        const result = new BinaryDecoder(eResource).decodeObject(superTypesCycleInput)
        expect(result.isErr()).toBeTruthy()
        expect(result.isErr() && result.error.message).toContain("cycle of super types")
    })

    // a package whose super types close a cycle is refused, by decode and decodeObject
    test.each([
        ["self", new Map([[0, [0]]])],
        [
            "two classes",
            new Map([
                [0, [1]],
                [1, [0]]
            ])
        ],
        [
            "three classes",
            new Map([
                [0, [1]],
                [1, [2]],
                [2, [0]]
            ])
        ],
        [
            "above a cycle",
            new Map([
                [2, [0]],
                [0, [1]],
                [1, [0]]
            ])
        ]
    ])("%s", (_, superTypes) => {
        const [data, objectData] = encodeSuperTypes(superTypes)

        const eResource = new EResourceSetImpl().createResource(new URI("file:///cycle.bin"))
        const result = new BinaryDecoder(eResource).decode(data)
        expect(result.isErr()).toBeTruthy()
        const messages = errors(eResource)
        expect(messages.length).toBe(1)
        expect(messages[0]).toContain("cycle of super types")
        expect(eResource.eContents().isEmpty()).toBeTruthy()

        const eObjectResource = new EResourceSetImpl().createResource(new URI("file:///cycle.bin"))
        const objectResult = new BinaryDecoder(eObjectResource).decodeObject(objectData)
        expect(objectResult.isErr() && objectResult.error.message).toContain("cycle of super types")
    })

    test("async", async () => {
        const [data, objectData] = encodeSuperTypes(new Map([[0, [0]]]))
        const eResource = new EResourceSetImpl().createResource(new URI("file:///cycle.bin"))
        await expect(new BinaryDecoder(eResource).decodeAsync(stream(data))).rejects.toThrow("cycle of super types")
        expect(errors(eResource).length).toBe(1)
        expect(eResource.eContents().isEmpty()).toBeTruthy()
        const eObjectResource = new EResourceSetImpl().createResource(new URI("file:///cycle.bin"))
        await expect(new BinaryDecoder(eObjectResource).decodeObjectAsync(stream(objectData))).rejects.toThrow("cycle of super types")
    })

    // a hierarchy without cycle, diamond included, is decoded
    test("diamond", () => {
        const [data] = encodeSuperTypes(
            new Map([
                [1, [0]],
                [2, [0, 1]]
            ])
        )
        const eResource = new EResourceSetImpl().createResource(new URI("file:///diamond.bin"))
        new BinaryDecoder(eResource).decode(data)
        expect(errors(eResource)).toEqual([])
        const ePackage = eResource.eContents().get(0) as EPackage
        const c = ePackage.getEClassifier("c") as EClass
        expect(c.getEAllAttributes().size()).toBe(3)
    })
})

// the values of the first object of an input, of the Ecore class name: id 0, package 0 (ns uri,
// no uri), class 0
function firstEcoreObject(name: string): unknown[] {
    return [0, 0, EcoreConstants.eNS_URI, -1, 0, name]
}

// the values of a new object of the Ecore class name, of id and class id, without features
function newEcoreObject(id: number, classID: number, name: string): unknown[] {
    return [id, 0, classID, name, 0]
}

// an input the metamodel does not allow is an error of decode and decodeObject, never a value of
// another type in a reference (soft.go audit G05)
describe("BinaryDecoder invalid input", () => {
    test.each([
        ["abstract class", [...firstEcoreObject("EClassifier"), 0], "abstract"],
        [
            "derived list",
            [...firstEcoreObject("EClass"), 1, "eAllAttributes", 1, ...newEcoreObject(1, 1, "EAttribute"), 0],
            "it is not saved"
        ],
        ["derived attribute", [...firstEcoreObject("EAttribute"), 1, "many", true, 0], "it is not saved"],
        [
            "container without its containment",
            [...firstEcoreObject("EClass"), 1, "ePackage", ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "it is not saved"
        ],
        [
            "object of another class in a list",
            [...firstEcoreObject("EPackage"), 1, "eClassifiers", 1, ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "is not a 'EClassifier'"
        ],
        [
            "object of another class in a map",
            [...firstEcoreObject("EAnnotation"), 1, "details", 1, ...newEcoreObject(1, 1, "EClass"), 0],
            "is not a 'EStringToStringMapEntry'"
        ],
        [
            "object of another class in super types",
            [...firstEcoreObject("EClass"), 1, "eSuperTypes", 1, ...newEcoreObject(1, 1, "EPackage"), 0],
            "is not a 'EClass'"
        ],
        [
            "object of another class in a single reference",
            [...firstEcoreObject("EAttribute"), 1, "eType", ...newEcoreObject(1, 1, "EAnnotation"), 0],
            "is not a 'EClassifier'"
        ],
        ["null in a map", [...firstEcoreObject("EAnnotation"), 1, "details", 1, -1, 0], "a list holds no null"],
        ["unknown package without uri", [0, 0, "i", -1], "unable to find package 'i'"]
    ])("%s", (_, object, message) => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///invalid.bin"))
        new BinaryDecoder(eResource).decode(encode([1, ...object]))
        const messages = eResource
            .getErrors()
            .toArray()
            .map((d: EDiagnostic) => d.message)
        expect(messages.length).toBeGreaterThan(0)
        expect(messages[0]).toContain(message)

        const other = new EResourceSetImpl().createResource(new URI("file:///invalid.bin"))
        const result = new BinaryDecoder(other).decodeObject(encode(object))
        expect(result.isErr()).toBeTruthy()
        expect(result.isErr() ? result.error.message : "").toContain(message)
    })
})

// the roots of a resource are not null, and each one is given once: a null root was added to the
// contents, a root given twice was added once (soft.go audit G08)
describe("BinaryDecoder invalid roots", () => {
    test.each([
        ["null root", [1, -1], "invalid root 0: a resource holds no null"],
        ["null root after a root", [2, ...firstEcoreObject("EPackage"), 0, -1], "invalid root 1: a resource holds no null"],
        ["root twice", [2, ...firstEcoreObject("EPackage"), 0, 0], "invalid root 1: an object of class 'EPackage' is already a root"]
    ])("%s", (_, values, message) => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///invalid.bin"))
        new BinaryDecoder(eResource).decode(encode(values))
        const messages = eResource
            .getErrors()
            .toArray()
            .map((d: EDiagnostic) => d.message)
        expect(messages[0]).toBe(message)
        expect(eResource.eContents().isEmpty()).toBeTruthy()
    })

    test("root referenced by a root before it", () => {
        // the super type of the class is a new object (id 1) of the known class 0, EClass, given
        // again by its id in the roots
        const values = [2, ...firstEcoreObject("EClass"), 1, "eSuperTypes", 1, 1, 0, 0, 0, 0, 1]
        const eResource = new EResourceSetImpl().createResource(new URI("file:///valid.bin"))
        new BinaryDecoder(eResource).decode(encode(values))
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        const contents = eResource.eContents()
        expect(contents.size()).toBe(2)
        expect((contents.get(0) as EClass).getESuperTypes().get(0)).toBe(contents.get(1))
    })
})

// the values of the first object of an input, an EPackage: id 0, package 0 (ns uri, no uri), class 0
const firstEPackage = [0, 0, EcoreConstants.eNS_URI, -1, 0, "EPackage"]

// packageWithClasses returns the values of an input: a package whose eClassifiers holds n new
// classes named c1 to cn, then eClassifiers again with the classes of ids again, if given
function packageWithClasses(n: number, again?: number[]): unknown[] {
    const values: unknown[] = [1, ...firstEPackage]
    // feature 1 "eClassifiers": n new classes (id, package 0, class 1, "EClass" the first time),
    // with their feature 1 "name" (named the first time)
    values.push(1, "eClassifiers", n)
    for (let i = 1; i <= n; i++) {
        values.push(i, 0, 1)
        if (i == 1) {
            values.push("EClass", 1, "name")
        } else {
            values.push(1)
        }
        values.push(`c${i}`, 0)
    }
    // feature 1 again, with the classes decoded before
    if (again) {
        values.push(1, again.length, ...again)
    }
    // end of the features of the package
    values.push(0)
    return values
}

function decodeValues(values: unknown[]): EResource {
    const eResource = new EResourceSetImpl().createResource(new URI("file:///list.bin"))
    new BinaryDecoder(eResource).decode(encode(values))
    return eResource
}

function resourceErrors(eResource: EResource): string[] {
    return eResource
        .getErrors()
        .toArray()
        .map((d: EDiagnostic) => d.message)
}

describe("BinaryDecoder list", () => {
    // a list feature given again with values the list does not hold all is refused (audit G04)
    test.each([
        ["fewer", [1]],
        ["none", []],
        ["others", [2, 3]]
    ])("again with other values: %s", (_, again) => {
        const eResource = decodeValues(packageWithClasses(3, again))
        const messages = resourceErrors(eResource)
        expect(messages.length).toBeGreaterThan(0)
        expect(messages[0]).toContain("invalid list")
    })

    // a list feature given again with the same values in another order takes that order
    test("again in another order", () => {
        const eResource = decodeValues(packageWithClasses(4, [3, 1, 4, 2]))
        expect(resourceErrors(eResource)).toEqual([])
        const ePackage = eResource.eContents().get(0) as EPackage
        const names = ePackage
            .getEClassifiers()
            .toArray()
            .map((c: EClassifier) => c.getName())
        expect(names).toEqual(["c3", "c1", "c4", "c2"])
    })
})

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

describe("BinaryDecoder", () => {
    test("unknown package", () => {
        const { resourceSet, nodeClass, ePackage } = createModel()
        const eResource = resourceSet.createResource(new URI("file:///a.bin"))
        eResource.eContents().add(ePackage.getEFactoryInstance().create(nodeClass))
        const bytes = new BinaryEncoder(eResource).encode(eResource).unwrap()

        const eDecoded = new EResourceImpl()
        eDecoded.setURI(new URI("file:///b.bin"))
        const result = new BinaryDecoder(eDecoded).decode(bytes)
        expect(result.isErr()).toBeTruthy()
        expect(eDecoded.getErrors().size()).toBe(1)
        expect(eDecoded.getErrors().get(0).message).toBe("unable to find package 'urn:codec-regressions'")
    })

    test("truncated buffer is reported", () => {
        const { resourceSet, nodeClass, ePackage } = createModel()
        const eResource = resourceSet.createResource(new URI("file:///a.bin"))
        eResource.eContents().add(ePackage.getEFactoryInstance().create(nodeClass))
        const bytes = new BinaryEncoder(eResource).encode(eResource).unwrap()

        const eDecoded = resourceSet.createResource(new URI("file:///b.bin"))
        const result = new BinaryDecoder(eDecoded).decode(bytes.subarray(0, bytes.length - 4))
        expect(result.isErr()).toBeTruthy()
        expect(eDecoded.getErrors().size()).toBe(1)
    })

    test("decodeAsync errors are reported", async () => {
        const { resourceSet } = createModel()
        const eDecoded = resourceSet.createResource(new URI("file:///b.bin"))
        await expect(new BinaryDecoder(eDecoded).decodeAsync(streamOf(Uint8Array.from([1, 2, 3])))).rejects.toThrow()
        expect(eDecoded.getErrors().size()).toBe(1)
    })
})

describe("Binary go parity", () => {
    test("features are decoded by name", () => {
        const m1 = model("http://pb", ["a", "b"])
        const o = m1.p.getEFactoryInstance().create(m1.c)
        o.eSet(m1.features["a"], "hello")
        o.eSet(m1.features["b"], 42)
        const r = m1.rs.createResource(new URI("file:///o.bin"))
        r.eContents().add(o)
        const bytes = new BinaryEncoder(r).encode(r).unwrap()

        // the reader numbers its features differently
        const m2 = model("http://pb", ["b", "a"])
        const r2 = m2.rs.createResource(new URI("file:///o2.bin"))
        expect(new BinaryDecoder(r2).decode(bytes).isOk()).toBeTruthy()
        const d = r2.eContents().get(0)
        expect(d.eGet(m2.features["a"])).toBe("hello")
        expect(d.eGet(m2.features["b"])).toBe(42)
    })

    test("an invalid object id is an error", () => {
        const m = model("http://pc")
        const o = m.p.getEFactoryInstance().create(m.c)
        const r = m.rs.createResource(new URI("file:///o.bin"))
        r.eContents().add(o)
        const bytes = new BinaryEncoder(r).encode(r).unwrap()
        // signature (9 bytes), version, number of objects, then the id of the first object
        const corrupt = Uint8Array.from(bytes)
        expect(corrupt[12]).toBe(0)
        corrupt[12] = 0xfb
        const r2 = m.rs.createResource(new URI("file:///o2.bin"))
        const result = new BinaryDecoder(r2).decode(corrupt)
        expect(result.isErr()).toBeTruthy()
        expect(result.isErr() && result.error.message).toBe("invalid object id -5")
    })

    test("int64 values held as bigint", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("l")
        p.setNsPrefix("l")
        p.setNsURI("http://l")
        p.setEFactoryInstance(f.createEFactory())
        const c = f.createEClass()
        c.setName("C")
        p.getEClassifiers().add(c)
        const values = f.createEAttribute()
        values.setName("v")
        values.setEType(getEcorePackage().getELong())
        c.getEStructuralFeatures().add(values)
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(p)

        for (const value of [12n, 2n ** 60n, -(2n ** 60n)]) {
            const o: EObject = p.getEFactoryInstance().create(c)
            o.eSet(values, value)
            const r = rs.createResource(new URI("file:///l.bin"))
            r.eContents().add(o)
            const bytes = new BinaryEncoder(r).encode(r).unwrap()
            const r2 = rs.createResource(new URI("file:///l2.bin"))
            expect(new BinaryDecoder(r2).decode(bytes).isOk()).toBeTruthy()
            expect(BigInt(r2.eContents().get(0).eGet(values))).toBe(value)
            rs.getResources().clear()
        }
    })
})

describe("64-bit integers of a dynamic data type", () => {
    // the factory of a dynamic package gives int64, long, java.lang.Long and java.math.BigInteger
    // values as bigint: they come back as bigint, exactly, beyond 2^53 too
    test.each(["int64", "long", "java.lang.Long", "java.math.BigInteger"])("%s", (instanceTypeName) => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("l")
        p.setNsPrefix("l")
        p.setNsURI("http://l/" + instanceTypeName)
        p.setEFactoryInstance(f.createEFactory())
        const dataType = f.createEDataType()
        dataType.setName("D")
        dataType.setInstanceTypeName(instanceTypeName)
        p.getEClassifiers().add(dataType)
        const c = f.createEClass()
        c.setName("C")
        p.getEClassifiers().add(c)
        const value = f.createEAttribute()
        value.setName("v")
        value.setEType(dataType)
        c.getEStructuralFeatures().add(value)
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(p)

        for (const v of [0n, 5n, -5n, 2n ** 53n + 1n, 2n ** 62n + 1n, -(2n ** 62n) - 1n, 2n ** 63n - 1n, -(2n ** 63n)]) {
            const o: EObject = p.getEFactoryInstance()!.create(c)
            o.eSet(value, v)
            const r = rs.createResource(new URI("file:///l.bin"))!
            r.eContents().add(o)
            const bytes = new BinaryEncoder(r).encode(r).unwrap()
            const r2 = rs.createResource(new URI("file:///l2.bin"))!
            expect(new BinaryDecoder(r2).decode(bytes).isOk()).toBeTruthy()
            expect(r2.eContents().get(0).eGet(value)).toBe(v)
            rs.getResources().clear()
        }
    })
})

// encodeShop returns the bytes of testdata/shop.bin, a shop whose package testdata/shop.ecore is in no
// registry: the input names the package by its uri
function encodeShop(): Uint8Array {
    const eResourceSet = new EResourceSetImpl()
    const ePackageResource = eResourceSet.getResource(new URI("testdata/shop.ecore"), true)!
    expect(ePackageResource.getErrors().isEmpty()).toBeTruthy()
    const ePackage = ePackageResource.eContents().get(0) as EPackage
    const eShopClass = ePackage.getEClassifier("Shop") as EClass
    const eResource = eResourceSet.createResource(new URI("testdata/shop.bin"))!
    eResource.eContents().add(ePackage.getEFactoryInstance().create(eShopClass))
    return new BinaryEncoder(eResource).encode(eResource).unwrap()
}

// decodeShop decodes bytes in testdata/shop.bin of eResourceSet and returns the resource
function decodeShop(eResourceSet: EResourceSet, bytes: Uint8Array, options?: Map<string, any>): EResource {
    const eResource = eResourceSet.createResource(new URI("testdata/shop.bin"))!
    new BinaryDecoder(eResource, options).decode(bytes)
    return eResource
}

describe("BinaryDecoder package loading", () => {
    // a package in no registry is loaded from the uri the input names, unless
    // BINARY_OPTION_NO_PACKAGE_LOADING is set: then only a package already in the resource set is
    // found (soft.go cc6f40b)
    test("BINARY_OPTION_NO_PACKAGE_LOADING keeps the decoder from loading a package the input names", () => {
        const bytes = encodeShop()
        const noLoading = new Map<string, any>([[BinaryOptions.BINARY_OPTION_NO_PACKAGE_LOADING, true]])

        // default: the package is loaded
        let eResourceSet = new EResourceSetImpl()
        let eResource = decodeShop(eResourceSet, bytes)
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(eResource.eContents().get(0).eClass().getName()).toBe("Shop")
        expect(eResourceSet.getResource(new URI("testdata/shop.ecore"), false)).toBeTruthy()

        // the option: the package is not loaded
        eResourceSet = new EResourceSetImpl()
        eResource = decodeShop(eResourceSet, bytes, noLoading)
        expect(eResource.getErrors().isEmpty()).toBeFalsy()
        expect(eResource.getErrors().get(0).message).toContain("unable to find package")
        expect(eResourceSet.getResource(new URI("testdata/shop.ecore"), false)).toBeFalsy()

        // the option and the package already in the resource set: it is found
        eResourceSet = new EResourceSetImpl()
        const ePackageResource = eResourceSet.getResource(new URI("testdata/shop.ecore"), true)!
        eResource = decodeShop(eResourceSet, bytes, noLoading)
        expect(eResource.getErrors().isEmpty()).toBeTruthy()
        expect(eResource.eContents().get(0).eClass().getEPackage()).toBe(ePackageResource.eContents().get(0))
    })
})

// an encoder or a decoder used for a second resource started from the tables of the first: the
// encoder wrote only back references, the decoder read them as objects of the first (soft.ts audit C09)
describe("BinaryEncoder and BinaryDecoder used twice", () => {
    test("encode and decode twice", () => {
        const { resourceSet, nodeClass, ePackage, name } = createModel()
        const r = resourceSet.createResource(new URI("file:///twice.bin"))
        const o = ePackage.getEFactoryInstance().create(nodeClass)
        o.eSet(name, "n")
        r.eContents().add(o)
        const encoder = new BinaryEncoder(r)
        const first = encoder.encode(r).unwrap()
        const second = encoder.encode(r).unwrap()
        expect(Array.from(second)).toEqual(Array.from(first))

        const decoded = resourceSet.createResource(new URI("file:///twice2.bin"))
        const decoder = new BinaryDecoder(decoded)
        expect(decoder.decode(first).isOk()).toBeTruthy()
        expect(decoder.decode(second).isOk()).toBeTruthy()
        expect(decoded.eContents().size()).toBe(2)
        expect(decoded.eContents().get(0)).not.toBe(decoded.eContents().get(1))
        expect(decoded.eContents().get(1).eGet(name)).toBe("n")
    })
})

// the ids of the objects are set in the id manager once the decoding succeeded: a failed one left
// objects of no resource in it (soft.ts audit C13)
describe("BinaryDecoder object ids", () => {
    const withID = [1, ...firstEcoreObject("EPackage"), -1, 7]

    test("set when the decoding succeeds", () => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///ids.bin"))
        const ids = new IncrementalIDManager()
        eResource.setObjectIDManager(ids)
        expect(new BinaryDecoder(eResource).decode(encode([...withID, 0])).isOk()).toBeTruthy()
        expect(ids.getEObject(7)).toBe(eResource.eContents().get(0))
    })

    test("not set when it fails", () => {
        const eResource = new EResourceSetImpl().createResource(new URI("file:///ids.bin"))
        const ids = new IncrementalIDManager()
        eResource.setObjectIDManager(ids)
        // truncated: the end of the features of the object is missing
        expect(new BinaryDecoder(eResource).decode(encode(withID)).isErr()).toBeTruthy()
        expect(eResource.eContents().isEmpty()).toBeTruthy()
        expect(ids.getEObject(7)).toBeNull()
    })
})

// an id that is not an integer, a float or NaN, passed the range tests and was used as an index;
// a date feature took any value (soft.ts audit C10)
describe("BinaryDecoder ids and dates", () => {
    test.each([
        ["object id 0.5 in a list", [...firstEcoreObject("EPackage"), 1, "eClassifiers", 1, 0.5, 0], "invalid object id 0.5"],
        ["object id NaN in a reference", [...firstEcoreObject("EAttribute"), 1, "eType", NaN, 0], "invalid object id NaN"],
        ["class id 0.5", [0, 0, EcoreConstants.eNS_URI, -1, 0.5, "EPackage", 0], "invalid class id 0.5"],
        ["class id -7", [0, 0, EcoreConstants.eNS_URI, -1, -7, "EPackage", 0], "invalid class id -7"],
        ["package id 0.5", [0, 0.5, EcoreConstants.eNS_URI, -1, 0, "EPackage", 0], "invalid package id 0.5"],
        ["feature id 1.5", [...firstEcoreObject("EPackage"), 1.5, "name", "p", 0], "invalid feature id"]
    ])("%s", (_, object, message) => {
        const messages = decodeErrors(encode([1, ...object]))
        expect(messages.length).toBeGreaterThan(0)
        expect(messages[0]).toContain(message)
    })

    test("a date feature holding another value", () => {
        const f = getEcoreFactory()
        const p = f.createEPackage()
        p.setName("dates")
        p.setNsURI("http://dates")
        p.setEFactoryInstance(f.createEFactory())
        const c = f.createEClass()
        c.setName("A")
        p.getEClassifiers().add(c)
        const date = f.createEAttribute()
        date.setName("date")
        date.setEType(getEcorePackage().getEDate())
        c.getEStructuralFeatures().add(date)
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(p)
        const r = rs.createResource(new URI("file:///dates.bin"))
        const o = p.getEFactoryInstance().create(c)
        o.eSet(date, "hello")
        r.eContents().add(o)
        const bytes = new BinaryEncoder(r).encode(r).unwrap()
        const messages = decodeErrors(bytes, undefined, rs)
        expect(messages[0]).toContain("invalid date hello")
    })
})
