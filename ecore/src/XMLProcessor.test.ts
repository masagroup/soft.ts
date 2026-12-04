// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { instance, mock, when } from "ts-mockito"
import { describe, expect, test, vi } from "vitest"
import { EPackage, EResourceImpl, EResourceSet, ExtendedMetaData, URI, XMLOptions, XMLProcessor } from "./internal.js"
import { createModel } from "./testing/CodecRegressions.js"

describe("XMLProcessor", () => {
    test("constructor.packages", () => {
        const mockPackage = mock<EPackage>()
        const ePackage = instance(mockPackage)
        const xmlProcessor = new XMLProcessor([ePackage])
        expect(xmlProcessor).not.toBeNull()
    })

    test("constructor.resourceset", () => {
        const mockEResourceSet = mock<EResourceSet>()
        const eResourceSet = instance(mockEResourceSet)
        when(mockEResourceSet.createResource(null!)).thenReturn(null!)
        const xmlProcessor = new XMLProcessor(eResourceSet)
        expect(xmlProcessor).not.toBeNull()
        expect(xmlProcessor.getResourceSet()).toBe(eResourceSet)
    })
})

describe("XMLProcessor", () => {
    test("load uses extended meta data", async () => {
        const { ePackage } = createModel()
        const processor = new XMLProcessor([ePackage])
        const load = vi.spyOn(EResourceImpl.prototype, "load").mockResolvedValue()
        try {
            await processor.load(new URI("a.xml"), new Map([["key", "value"]]))
            const options = load.mock.calls[0][0]!
            expect(options.get(XMLOptions.EXTENDED_META_DATA)).toBeInstanceOf(ExtendedMetaData)
            expect(options.get("key")).toBe("value")
        } finally {
            load.mockRestore()
        }
    })
})

describe("XMLProcessor.loadFromStream", () => {
    const document = '<?xml version="1.0" encoding="UTF-8"?><p:Node xmlns:p="urn:codec-regressions" name="n"/>'
    const streamOf = (text: string) =>
        new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode(text))
                controller.close()
            }
        })

    // a processor of packages does not keep the resources it loads from streams (audit B17)
    test("packages: a new resource set per call", async () => {
        const { ePackage } = createModel()
        const processor = new XMLProcessor([ePackage])
        const first = await processor.loadFromStream(streamOf(document))
        const second = await processor.loadFromStream(streamOf(document))
        expect(first.eResourceSet()).not.toBe(second.eResourceSet())
        expect(processor.getResourceSet().getResources().size()).toBe(0)
    })

    // a processor of a given resource set loads into it, where the resources stay
    test("resource set: the resource stays in it", async () => {
        const { ePackage } = createModel()
        const resourceSet = new XMLProcessor([ePackage]).getResourceSet()
        const processor = new XMLProcessor(resourceSet)
        const resource = await processor.loadFromStream(streamOf(document))
        expect(resource.eResourceSet()).toBe(resourceSet)
        expect(resourceSet.getResources().size()).toBe(1)
    })
})
