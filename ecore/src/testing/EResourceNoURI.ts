// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EClass, EReference, EResourceSetImpl, getEcoreFactory } from "../internal.js"

// a resource set whose package registry has the links package: a Node with a next Node
export function newLinksResourceSet(): { rs: EResourceSetImpl; node: EClass; next: EReference } {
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
