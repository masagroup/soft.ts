// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EResourceSetImpl, getEcoreFactory, getEcorePackage, UNBOUNDED_MULTIPLICITY } from "../internal.js"

export function createModel() {
    const factory = getEcoreFactory()
    const ePackage = factory.createEPackage()
    ePackage.setName("p")
    ePackage.setNsPrefix("p")
    ePackage.setNsURI("urn:codec-regressions")

    const nodeClass = factory.createEClass()
    nodeClass.setName("Node")
    ePackage.getEClassifiers().add(nodeClass)

    const tags = factory.createEAttribute()
    tags.setName("tags")
    tags.setEType(getEcorePackage().getEString())
    tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
    nodeClass.getEStructuralFeatures().add(tags)

    const name = factory.createEAttribute()
    name.setName("name")
    name.setEType(getEcorePackage().getEString())
    name.setDefaultValueLiteral("default")
    nodeClass.getEStructuralFeatures().add(name)

    const children = factory.createEReference()
    children.setName("children")
    children.setEType(nodeClass)
    children.setContainment(true)
    children.setUpperBound(UNBOUNDED_MULTIPLICITY)
    nodeClass.getEStructuralFeatures().add(children)

    const ref = factory.createEReference()
    ref.setName("ref")
    ref.setEType(nodeClass)
    ref.setResolveProxies(true)
    nodeClass.getEStructuralFeatures().add(ref)

    const resourceSet = new EResourceSetImpl()
    resourceSet.getPackageRegistry().registerPackage(ePackage)
    return { ePackage, nodeClass, tags, name, children, ref, resourceSet }
}

export function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk)
            controller.close()
        }
    })
}
