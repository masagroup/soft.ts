// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

// regressions of the ecore fixes of soft.go #209
import { getEcoreFactory, getEcorePackage, ImmutableEList } from "../internal.js"

export function model() {
    const f = getEcoreFactory()
    const p = f.createEPackage()
    p.setName("p")
    p.setNsURI("http://p")
    const x = f.createEClass()
    x.setName("X")
    const x1 = f.createEAttribute()
    x1.setName("x1")
    x1.setEType(getEcorePackage().getEString())
    x.getEStructuralFeatures().add(x1)
    const y = f.createEClass()
    y.setName("Y")
    const y1 = f.createEAttribute()
    y1.setName("y1")
    y1.setEType(getEcorePackage().getEInt())
    y.getEStructuralFeatures().add(y1)
    const c = f.createEClass()
    c.setName("C")
    c.getESuperTypes().add(x)
    c.getESuperTypes().add(y)
    p.getEClassifiers().addAll(new ImmutableEList([x, y, c]))
    return { f, p, x, y, c, x1, y1 }
}
