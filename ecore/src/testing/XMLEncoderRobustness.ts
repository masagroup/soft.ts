// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    EClass,
    EObject,
    EPackage,
    EReference,
    EResource,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "../internal.js"

export class RobustnessModel {
    ePackage: EPackage
    root: EClass
    item: EClass
    ref: EReference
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
        this.ref = f.createEReference()
        this.ref.setName("ref")
        this.ref.setEType(this.item)
        this.root.getEStructuralFeatures().add(this.ref)
        this.refs = f.createEReference()
        this.refs.setName("refs")
        this.refs.setEType(this.item)
        this.refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.root.getEStructuralFeatures().add(this.refs)
        this.ePackage.getEClassifiers().add(this.root)
        this.ePackage.getEClassifiers().add(this.item)
    }

    newResource(): EResource {
        const eResourceSet = new EResourceSetImpl()
        eResourceSet.getPackageRegistry().registerPackage(this.ePackage)
        return eResourceSet.createResource(new URI("robust.xml"))
    }

    create(eClass: EClass): EObject {
        return this.ePackage.getEFactoryInstance().create(eClass)
    }
}
