// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { instance, mock, when } from "ts-mockito"
import { describe, expect, test } from "vitest"
import fs from "fs"
import { EResourceSet, EResourceSetImpl, getEcorePackage, isEPackage, XMIProcessor } from "./internal.js"

describe("XMIProcessor", () => {
    test("constructor.no.resourceset", () => {
        const xmlProcessor = new XMIProcessor()
        expect(xmlProcessor).not.toBeNull()
        expect(xmlProcessor.getResourceSet()).not.toBeNull()
    })

    test("constructor.resourceset", () => {
        const mockEResourceSet = mock<EResourceSet>()
        const eResourceSet = instance(mockEResourceSet)
        when(mockEResourceSet.createResource(null!)).thenReturn(null!)
        const xmlProcessor = new XMIProcessor(eResourceSet)
        expect(xmlProcessor).not.toBeNull()
        expect(xmlProcessor.getResourceSet()).toBe(eResourceSet)
    })
})

// an xmi document read from a stream is decoded as xmi, not as xml, which rejected its xmi:version
// with "Feature version not found" (soft.ts audit D21)
describe("XMIProcessor.loadFromStream", () => {
    const streamOf = (bytes: Uint8Array) =>
        new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(bytes)
                controller.close()
            }
        })
    const document = new Uint8Array(fs.readFileSync("testdata/library.simple.ecore"))

    test("its own resource set", async () => {
        const resource = await new XMIProcessor().loadFromStream(streamOf(document))
        expect(resource.getURI()?.toString()).toBe("file:///*.xmi")
        expect(
            resource
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        const root = resource.eContents().get(0)
        expect(isEPackage(root) && root.getName()).toBe("library")
    })

    test("a given resource set: the xmi codec is registered in it", async () => {
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(getEcorePackage())
        const resource = await new XMIProcessor(rs).loadFromStream(streamOf(document))
        expect(
            resource
                .getErrors()
                .toArray()
                .map((e) => e.message)
        ).toEqual([])
        expect(rs.getCodecRegistry().getExtensionToCodecMap().has("xmi")).toBe(true)
    })
})
