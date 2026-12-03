// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import {
    EAttribute,
    EClass,
    EDataType,
    EReference,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    UNBOUNDED_MULTIPLICITY
} from "../internal.js"

// UnsetTestModel is a class C, with a single-valued attribute of each kind, a many-valued unsettable
// attribute, an unsettable reference, a containment and a bidirectional reference (to the friendOf
// of a class Child)
export class UnsetTestModel {
    c: EClass
    child: EClass
    attribute: EAttribute
    unsettableAttribute: EAttribute
    intAttribute: EAttribute
    // a date has no default value: it can be set to null
    unsettableDate: EAttribute
    unsettableMany: EAttribute
    unsettableReference: EReference
    contents: EReference
    friends: EReference
    friendOf: EReference

    constructor() {
        const factory = getEcoreFactory()
        this.c = factory.createEClass()
        this.c.setName("C")
        this.child = factory.createEClass()
        this.child.setName("Child")

        const newAttribute = (name: string, eType: EDataType): EAttribute => {
            const a = factory.createEAttribute()
            a.setName(name)
            a.setEType(eType)
            return a
        }
        this.attribute = newAttribute("attribute", getEcorePackage().getEString())
        this.attribute.setDefaultValueLiteral("default")
        this.unsettableAttribute = newAttribute("unsettableAttribute", getEcorePackage().getEString())
        this.unsettableAttribute.setDefaultValueLiteral("default")
        this.unsettableAttribute.setUnsettable(true)
        this.intAttribute = newAttribute("intAttribute", getEcorePackage().getEInt())
        this.unsettableDate = newAttribute("unsettableDate", getEcorePackage().getEDate())
        this.unsettableDate.setUnsettable(true)
        this.unsettableMany = newAttribute("unsettableMany", getEcorePackage().getEString())
        this.unsettableMany.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.unsettableMany.setUnsettable(true)

        const newReference = (name: string, eType: EClass, many: boolean): EReference => {
            const r = factory.createEReference()
            r.setName(name)
            r.setEType(eType)
            if (many) {
                r.setUpperBound(UNBOUNDED_MULTIPLICITY)
            }
            return r
        }
        this.unsettableReference = newReference("unsettableReference", this.child, false)
        this.unsettableReference.setUnsettable(true)
        this.contents = newReference("contents", this.child, true)
        this.contents.setContainment(true)
        this.friends = newReference("friends", this.child, true)
        this.friendOf = newReference("friendOf", this.c, true)
        this.friends.setEOpposite(this.friendOf)
        this.friendOf.setEOpposite(this.friends)

        this.c
            .getEStructuralFeatures()
            .addAll(
                new ImmutableEList([
                    this.attribute,
                    this.unsettableAttribute,
                    this.intAttribute,
                    this.unsettableDate,
                    this.unsettableMany,
                    this.unsettableReference,
                    this.contents,
                    this.friends
                ])
            )
        this.child.getEStructuralFeatures().add(this.friendOf)
    }
}
