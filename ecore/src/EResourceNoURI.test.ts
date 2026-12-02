// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Err } from "ts-results-es"
import { describe, expect, test, vi } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { Encoder } from "./msgpack/Encoder.js"
import {
    EClass,
    ECodec,
    ECodecRegistry,
    EcoreUtils,
    EDecoder,
    EEncoder,
    EObject,
    EReference,
    EResource,
    EResourceSetImpl,
    EURIConverter,
    getEcoreFactory,
    URI,
    XMLOptions
} from "./internal.js"
import { XMLDecoder } from "./XMLDecoder.js"
import { XMLEncoder } from "./XMLEncoder.js"

// a resource set whose package registry has the links package: a Node with a next Node
function newLinksResourceSet(): { rs: EResourceSetImpl; node: EClass; next: EReference } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("links")
    ePackage.setNsPrefix("links")
    ePackage.setNsURI("http://links")
    ePackage.setEFactoryInstance(f.createEFactory())
    const node = f.createEClass()
    node.setName("Node")
    ePackage.getEClassifiers().add(node)
    const next = f.createEReference()
    next.setName("next")
    next.setEType(node)
    node.getEStructuralFeatures().add(next)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(ePackage)
    return { rs, node, next }
}

// two resources without uri: the node of the first one references the node of the second one
function newLinkedResources(): { rs: EResourceSetImpl; next: EReference; r1: EResource; r2: EResource; b: EObject } {
    const { rs, node, next } = newLinksResourceSet()
    const factory = node.getEPackage()!.getEFactoryInstance()!
    const r1 = rs.createResource(null!)
    const r2 = rs.createResource(null!)
    const a = factory.create(node)
    const b = factory.create(node)
    r1.eContents().add(a)
    r2.eContents().add(b)
    a.eSet(next, b)
    return { rs, next, r1, r2, b }
}

describe("a resource without uri", () => {
    test("loads and saves nothing", async () => {
        const rs = new EResourceSetImpl()
        const r = rs.createResource(null!)
        await r.load()
        r.loadSync()
        expect(r.isLoaded()).toBeFalsy()
        await r.save()
        r.saveSync()
        expect(r.getErrors().isEmpty()).toBeTruthy()
    })

    test("gives its objects a uri of their fragment", () => {
        const { r2, b } = newLinkedResources()
        const uri = EcoreUtils.getURI(b)
        expect(uri.toString()).toBe("#" + r2.getURIFragment(b))
    })

    test("is referenced by a fragment in xml", () => {
        const { r1, r2, b } = newLinkedResources()
        const r = new XMLEncoder(r1).encode(r1)
        expect(r.isOk()).toBeTruthy()
        const xml = new TextDecoder().decode(r.unwrap())
        expect(xml).toContain(`<next href="#${r2.getURIFragment(b)}"/>`)
    })

    test("decodes a binary document whose uris are relative to it", () => {
        const { rs, node } = newLinksResourceSet()
        // the encoder writes the uri of its own resource as "": the package here (id, ns uri, uri id,
        // uri, fragment), then the class (id, name) and the end of the features of the object
        const e = new Encoder()
        e.encodeBinary(Uint8Array.from([137, 101, 109, 102, 10, 13, 26, 10]))
        e.encodeNumber(0)
        for (const value of [1, 0, 0, "http://links", 0, "", "//", 0, "Node", 0]) {
            e.encode(value)
        }
        const r = rs.createResource(null!)
        const result = new BinaryDecoder(r).decode(e.bytes())
        expect(result.isOk()).toBeTruthy()
        expect(r.eContents().size()).toBe(1)
        expect(r.eContents().get(0).eClass()).toBe(node)
    })
})
describe("saveSync", () => {
    test("writes nothing when the encoding fails, and reports its error", () => {
        const codec: ECodec = {
            newEncoder(): EEncoder {
                return { encode: () => Err(new Error("encode error")) } as unknown as EEncoder
            },
            newDecoder(): EDecoder | null {
                return null
            }
        }
        const writeSync = vi.fn()
        const rs = new EResourceSetImpl()
        rs.setCodecRegistry({ getCodec: () => codec } as unknown as ECodecRegistry)
        rs.setURIConverter({ writeSync, normalize: (uri: URI) => uri } as unknown as EURIConverter)
        const r = rs.createResource(new URI("test.t"))
        r.saveSync()
        expect(writeSync).not.toHaveBeenCalled()
        expect(r.getErrors().size()).toBe(1)
        expect(r.getErrors().get(0).message).toBe("encode error")
    })

    test("reports the error of the xml encoder once", () => {
        const { r1 } = newLinkedResources()
        const writeSync = vi.fn()
        r1.eResourceSet()!.setURIConverter({ writeSync, normalize: (uri: URI) => uri } as unknown as EURIConverter)
        r1.setURI(new URI("test.xml"))
        // the xml encoder adds its error to the errors of the resource itself
        r1.saveSync(new Map<string, any>([[XMLOptions.ENCODING, "EBCDIC"]]))
        expect(writeSync).not.toHaveBeenCalled()
        expect(r1.getErrors().size()).toBe(1)
        expect(r1.getErrors().get(0).message).toContain("EBCDIC")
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
