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
    EList,
    EObject,
    EObjectInternal,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"

function newModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("fragment")
    ePackage.setNsURI("urn:fragment")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("Node")
    ePackage.getEClassifiers().add(eClass)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(eClass)
    children.setContainment(true)
    children.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const refs = f.createEReference()
    refs.setName("refs")
    refs.setEType(eClass)
    refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const tags = f.createEAttribute()
    tags.setName("tags")
    tags.setEType(getEcorePackage().getEString())
    tags.setUpperBound(UNBOUNDED_MULTIPLICITY)
    eClass.getEStructuralFeatures().add(children)
    eClass.getEStructuralFeatures().add(refs)
    eClass.getEStructuralFeatures().add(tags)
    return { eClass, children, refs, tags, eFactory: ePackage.getEFactoryInstance()! }
}

// a fragment that designates no object finds none, and a proxy with such a fragment stays a proxy:
// each one threw in the getter that resolved the proxy, far from the load (soft.go audit A04/D03)
describe("malformed fragment", () => {
    const m = newModel()
    const rs = new EResourceSetImpl()
    const target = m.eFactory.create(m.eClass)
    ;(target.eGet(m.children) as EList<EObject>).add(m.eFactory.create(m.eClass))
    ;(target.eGet(m.tags) as EList<string>).add("x")
    const targetResource = rs.createResource(new URI("target.xml"))
    targetResource.eContents().add(target)

    test("valid", () => {
        expect(targetResource.getEObject("//@children.0")).not.toBeNull()
    })

    test.each([
        "//@nofeature",
        "//@nofeature.0",
        "//@children.-1",
        "//@children.x",
        "//@tags.0", // a many attribute: its values are not objects
        "//children.0", // no '@'
        "//",
        "/0/@children.0/"
    ])("%s", (fragment) => {
        expect(targetResource.getEObject(fragment)).toBeNull()

        const source = m.eFactory.create(m.eClass)
        const proxy = m.eFactory.create(m.eClass) as EObjectInternal
        proxy.eSetProxyURI(new URI("target.xml#" + fragment))
        ;(source.eGet(m.refs) as EList<EObject>).add(proxy)
        rs.createResource(new URI("source.xml")).eContents().add(source)
        expect((source.eGet(m.refs) as EList<EObject>).get(0)).toBe(proxy)
    })
})
