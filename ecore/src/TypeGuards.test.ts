// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { describe, expect, test } from "vitest"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { BinaryEncoder } from "./BinaryEncoder.js"
import {
    DynamicEObjectImpl,
    EClass,
    EFactoryExt,
    EObject,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    isEClass,
    URI
} from "./internal.js"

// an object of a class Method with a boolean attribute abstract, with the accessor isAbstract a
// generated class has
class MethodImpl extends DynamicEObjectImpl {
    isAbstract(): boolean {
        return this.eGet(this.eClass().getEStructuralFeatureFromName("abstract")!) as boolean
    }
}

class MethodFactory extends EFactoryExt {
    create(eClass: EClass): EObject {
        const o = new MethodImpl()
        o.setEClass(eClass)
        return o
    }
}

function newMethodPackage() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("m")
    ePackage.setNsPrefix("m")
    ePackage.setNsURI("http://m")
    ePackage.setEFactoryInstance(new MethodFactory())
    const method = f.createEClass()
    method.setName("Method")
    ePackage.getEClassifiers().add(method)
    const abstract = f.createEAttribute()
    abstract.setName("abstract")
    abstract.setEType(getEcorePackage().getEBoolean())
    method.getEStructuralFeatures().add(abstract)
    return { ePackage, method, abstract }
}

describe("an object with an isAbstract method", () => {
    test("is not a class", () => {
        const { ePackage, method } = newMethodPackage()
        expect(isEClass(ePackage.getEFactoryInstance().create(method))).toBeFalsy()
        expect(isEClass(method)).toBeTruthy()
    })

    test("is decoded from binary", () => {
        const { ePackage, method, abstract } = newMethodPackage()
        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const r = rs.createResource(new URI("m.bin"))
        const o = ePackage.getEFactoryInstance().create(method)
        o.eSet(abstract, true)
        r.eContents().add(o)
        const bytes = new BinaryEncoder(r).encode(r)
        expect(bytes.isOk()).toBeTruthy()
        const r2 = rs.createResource(new URI("m2.bin"))
        expect(new BinaryDecoder(r2).decode(bytes.unwrap()).isOk()).toBeTruthy()
        expect(r2.getErrors().isEmpty()).toBeTruthy()
        expect(r2.eContents().get(0).eGet(abstract)).toBe(true)
    })
})
