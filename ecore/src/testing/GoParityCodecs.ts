// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// regressions of the codec fixes of soft.go #209

import { EAttribute, EResourceSetImpl, getEcoreFactory, getEcorePackage } from "../internal.js"

export const encoder = new TextEncoder()

// a package whose class C has the features a (string) and b (int) in the given order
export function model(nsURI: string, order: string[] = ["a", "b"]) {
    const f = getEcoreFactory()
    const p = f.createEPackage()
    p.setName("p")
    p.setNsPrefix("p")
    p.setNsURI(nsURI)
    p.setEFactoryInstance(f.createEFactory())
    const eInt = f.createEDataType()
    eInt.setName("Int")
    eInt.setInstanceTypeName("int")
    p.getEClassifiers().add(eInt)
    const eEnum = f.createEEnum()
    eEnum.setName("E")
    p.getEClassifiers().add(eEnum)
    const literal = f.createEEnumLiteral()
    literal.setName("x")
    literal.setLiteral("x")
    literal.setValue(0)
    eEnum.getELiterals().add(literal)
    const c = f.createEClass()
    c.setName("C")
    p.getEClassifiers().add(c)
    const features: Record<string, EAttribute> = {}
    for (const name of order) {
        const a = f.createEAttribute()
        a.setName(name)
        a.setEType(name == "a" ? getEcorePackage().getEString() : eInt)
        c.getEStructuralFeatures().add(a)
        features[name] = a
    }
    const count = f.createEAttribute()
    count.setName("count")
    count.setEType(eInt)
    c.getEStructuralFeatures().add(count)
    const e = f.createEAttribute()
    e.setName("e")
    e.setEType(eEnum)
    c.getEStructuralFeatures().add(e)
    const s = f.createEAttribute()
    s.setName("s")
    s.setEType(getEcorePackage().getEString())
    c.getEStructuralFeatures().add(s)
    const rs = new EResourceSetImpl()
    rs.getPackageRegistry().registerPackage(p)
    return { p, c, features, count, e, s, rs }
}
