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
import {
    DynamicEObjectImpl,
    EAttribute,
    EAttributeExt,
    EClass,
    EClassExt,
    EFactoryExt,
    EObject,
    EOperation,
    EOperationExt,
    EReferenceExt,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    isEClass,
    URI
} from "./internal.js"
import { BinaryDecoder } from "./BinaryDecoder.js"
import { BinaryEncoder } from "./BinaryEncoder.js"

function containsSubClass(eSuper: EClassExt, eClass: EClassExt): boolean {
    return eSuper.getSubClasses().indexOf(eClass) != -1
}

describe("EClassExt", () => {
    test("isEClass", () => {
        const cls = new EClassExt()
        expect(isEClass(cls)).toBe(true)

        const primitives = [42, "string", true, false, null, undefined, Symbol("sym"), 100n]
        for (const p of primitives) {
            expect(isEClass(p as any)).toBe(false)
        }
    })

    // like EMF, the derived references are containment and cross reference features
    test("features subsets include the derived references", () => {
        const f = getEcoreFactory()
        const library = f.createEClass()
        const newReference = (name: string, containment: boolean, derived: boolean) => {
            const r = f.createEReference()
            r.setName(name)
            r.setEType(library)
            r.setContainment(containment)
            r.setDerived(derived)
            library.getEStructuralFeatures().add(r)
            return r
        }
        const items = newReference("items", true, false)
        const books = newReference("books", true, true)
        const favorites = newReference("favorites", false, false)
        const featured = newReference("featured", false, true)
        expect(library.getEContainmentFeatures().toArray()).toEqual([items, books])
        expect(library.getECrossReferenceFeatures().toArray()).toEqual([favorites, featured])
    })

    test("instance", () => {
        const eClass = new EClassExt()
        eClass.setName("eClass")
        expect(eClass.getName()).toBe("eClass")
        expect(eClass.getEAllAttributes().isEmpty()).toBeTruthy()
    })

    test("superTypes", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        const eSuperClass2 = new EClassExt()
        const eSuperClass3 = new EClassExt()
        const eSuperClassClass = new EClassExt()

        eClass.getESuperTypes().add(eSuperClass)
        eSuperClass.getESuperTypes().add(eSuperClassClass)

        // test super types getters
        expect(eClass.getESuperTypes().toArray()).toEqual([eSuperClass])
        expect(eClass.getEAllSuperTypes().toArray()).toEqual([eSuperClassClass, eSuperClass])
        expect(containsSubClass(eSuperClass, eClass)).toBeTruthy()

        // remove super class
        eClass.getESuperTypes().remove(eSuperClass)
        expect(containsSubClass(eSuperClass, eClass)).toBeFalsy()

        // add many super classes
        eClass.getESuperTypes().addAll(new ImmutableEList([eSuperClass, eSuperClass2]))
        expect(containsSubClass(eSuperClass, eClass)).toBeTruthy()
        expect(containsSubClass(eSuperClass2, eClass)).toBeTruthy()

        // set super classes
        eClass.getESuperTypes().set(1, eSuperClass3)
        expect(containsSubClass(eSuperClass, eClass)).toBeTruthy()
        expect(containsSubClass(eSuperClass3, eClass)).toBeTruthy()
    })

    test("featuresAdd", () => {
        const eClass = new EClassExt()
        const eAttribute = new EAttributeExt()
        expect(eAttribute.getFeatureID()).toBe(-1)

        eClass.getEStructuralFeatures().add(eAttribute)

        expect(eClass.getFeatureCount()).toBe(1)
        expect(eAttribute.getFeatureID()).toBe(0)
        expect(eAttribute.getEContainingClass()).toBe(eClass)
    })

    test("featuresGetter", () => {
        const eClass = new EClassExt()
        const eAttribute1 = new EAttributeExt()
        const eAttribute2 = new EAttributeExt()
        const eReference1 = new EReferenceExt()
        const eReference2 = new EReferenceExt()

        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eAttribute1, eReference1, eAttribute2, eReference2]))

        // feature ids
        expect(eClass.getFeatureCount()).toBe(4)
        expect(eClass.getEStructuralFeature(0)).toBe(eAttribute1)
        expect(eClass.getEStructuralFeature(1)).toBe(eReference1)
        expect(eClass.getEStructuralFeature(2)).toBe(eAttribute2)
        expect(eClass.getEStructuralFeature(3)).toBe(eReference2)
        expect(eClass.getEStructuralFeature(4)).toBe(null)
        expect(eAttribute1.getFeatureID()).toBe(0)
        expect(eReference1.getFeatureID()).toBe(1)
        expect(eAttribute2.getFeatureID()).toBe(2)
        expect(eReference2.getFeatureID()).toBe(3)
        expect(eClass.getFeatureID(eAttribute1)).toBe(0)
        expect(eClass.getFeatureID(eReference1)).toBe(1)
        expect(eClass.getFeatureID(eAttribute2)).toBe(2)
        expect(eClass.getFeatureID(eReference2)).toBe(3)

        // collections
        expect(eClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute1, eReference1, eAttribute2, eReference2])
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute1, eAttribute2])
        expect(eClass.getEAllReferences().toArray()).toEqual([eReference1, eReference2])
        expect(eClass.getEAttributes().toArray()).toEqual([eAttribute1, eAttribute2])
        expect(eClass.getEReferences().toArray()).toEqual([eReference1, eReference2])

        // insert another attribute front
        const eAttribute3 = new EAttributeExt()
        eClass.getEStructuralFeatures().insert(0, eAttribute3)
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute3, eAttribute1, eAttribute2])
        expect(eClass.getEAttributes().toArray()).toEqual([eAttribute3, eAttribute1, eAttribute2])
        expect(eClass.getFeatureCount()).toBe(5)
        expect(eClass.getEStructuralFeature(0)).toBe(eAttribute3)
        expect(eClass.getEStructuralFeature(1)).toBe(eAttribute1)
        expect(eClass.getEStructuralFeature(2)).toBe(eReference1)
        expect(eClass.getEStructuralFeature(3)).toBe(eAttribute2)
        expect(eClass.getEStructuralFeature(4)).toBe(eReference2)
        expect(eAttribute3.getFeatureID()).toBe(0)
        expect(eAttribute1.getFeatureID()).toBe(1)
        expect(eReference1.getFeatureID()).toBe(2)
        expect(eAttribute2.getFeatureID()).toBe(3)
        expect(eReference2.getFeatureID()).toBe(4)
    })

    // the lookups by ID follow the features of a super type added after a first lookup
    test("featuresLookupsAfterSuperTypeAdded", () => {
        const eClass = new EClassExt()
        const eAttribute = new EAttributeExt()
        eClass.getEStructuralFeatures().add(eAttribute)
        expect(eClass.getFeatureCount()).toBe(1)
        expect(eClass.getEStructuralFeature(0)).toBe(eAttribute)
        expect(eClass.getEStructuralFeature(-1)).toBe(null)

        const eSuperClass = new EClassExt()
        const eSuperAttribute = new EAttributeExt()
        eSuperClass.getEStructuralFeatures().add(eSuperAttribute)
        eClass.getESuperTypes().add(eSuperClass)
        expect(eClass.getFeatureCount()).toBe(2)
        expect(eClass.getEStructuralFeature(0)).toBe(eSuperAttribute)
        expect(eClass.getEStructuralFeature(1)).toBe(eAttribute)
        expect(eClass.getFeatureID(eAttribute)).toBe(1)
        expect(eClass.getFeatureID(eSuperAttribute)).toBe(0)
    })

    test("featuresGettersWithSuperType", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)

        const eAttribute1 = new EAttributeExt()
        const eAttribute2 = new EAttributeExt()
        const eReference1 = new EReferenceExt()
        const eReference2 = new EReferenceExt()

        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eAttribute1, eReference1]))
        eSuperClass.getEStructuralFeatures().addAll(new ImmutableEList([eAttribute2, eReference2]))

        // collections
        expect(eSuperClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute2, eReference2])
        expect(eSuperClass.getEAllAttributes().toArray()).toEqual([eAttribute2])
        expect(eSuperClass.getEAttributes().toArray()).toEqual([eAttribute2])
        expect(eSuperClass.getEAllReferences().toArray()).toEqual([eReference2])
        expect(eSuperClass.getEReferences().toArray()).toEqual([eReference2])

        expect(eClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute2, eReference2, eAttribute1, eReference1])
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute2, eAttribute1])
        expect(eClass.getEAttributes().toArray()).toEqual([eAttribute1])
        expect(eClass.getEAllReferences().toArray()).toEqual([eReference2, eReference1])
        expect(eClass.getEReferences().toArray()).toEqual([eReference1])

        eClass.getESuperTypes().remove(eSuperClass)

        expect(eClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute1, eReference1])
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute1])
        expect(eClass.getEAttributes().toArray()).toEqual([eAttribute1])
        expect(eClass.getEAllReferences().toArray()).toEqual([eReference1])
        expect(eClass.getEReferences().toArray()).toEqual([eReference1])
    })

    test("featuresGetFromName", () => {
        const eClass = new EClassExt()
        const eAttribute1 = new EAttributeExt()
        eAttribute1.setName("MyAttribute1")
        const eAttribute2 = new EAttributeExt()
        eAttribute2.setName("MyAttribute2")
        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eAttribute1, eAttribute2]))
        expect(eClass.getEStructuralFeatureFromName("MyAttribute1")).toBe(eAttribute1)
        expect(eClass.getEStructuralFeatureFromName("MyAttribute2")).toBe(eAttribute2)
        expect(eClass.getEStructuralFeatureFromName("MyAttribute3")).toBeNull()
    })

    test("attributeID", () => {
        const eClass = new EClassExt()
        expect(eClass.getEIDAttribute()).toEqual(null)

        const eAttribute = new EAttributeExt()
        eClass.getEStructuralFeatures().add(eAttribute)

        eAttribute.setID(true)
        expect(eClass.getEIDAttribute()).toEqual(eAttribute)

        eAttribute.setID(false)
        expect(eClass.getEIDAttribute()).toEqual(null)
    })

    test("operationsGetter", () => {
        const eClass = new EClassExt()
        const eOperation1 = new EOperationExt()
        const eOperation2 = new EOperationExt()

        eClass.getEOperations().addAll(new ImmutableEList([eOperation1, eOperation2]))

        expect(eClass.getOperationCount()).toBe(2)
        expect(eClass.getEOperation(0)).toBe(eOperation1)
        expect(eClass.getEOperation(1)).toBe(eOperation2)
        expect(eClass.getEOperation(2)).toBe(null)
        expect(eOperation1.getOperationID()).toBe(0)
        expect(eOperation2.getOperationID()).toBe(1)
        expect(eClass.getOperationID(eOperation1)).toBe(0)
        expect(eClass.getOperationID(eOperation2)).toBe(1)

        expect(eClass.getEAllOperations().toArray()).toEqual([eOperation1, eOperation2])
        expect(eClass.getEOperations().toArray()).toEqual([eOperation1, eOperation2])

        const eOperation3 = new EOperationExt()
        eClass.getEOperations().insert(0, eOperation3)

        expect(eClass.getOperationCount()).toBe(3)
        expect(eClass.getEOperation(0)).toBe(eOperation3)
        expect(eClass.getEOperation(1)).toBe(eOperation1)
        expect(eClass.getEOperation(2)).toBe(eOperation2)
        expect(eOperation3.getOperationID()).toBe(0)
        expect(eOperation1.getOperationID()).toBe(1)
        expect(eOperation2.getOperationID()).toBe(2)
        expect(eClass.getOperationID(eOperation3)).toBe(0)
        expect(eClass.getOperationID(eOperation1)).toBe(1)
        expect(eClass.getOperationID(eOperation2)).toBe(2)
    })

    test("operationsGetterWithSuperTypes", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)

        const eOperation1 = new EOperationExt()
        const eOperation2 = new EOperationExt()

        eClass.getEOperations().add(eOperation1)
        eSuperClass.getEOperations().add(eOperation2)

        expect(eSuperClass.getEAllOperations().toArray()).toEqual([eOperation2])
        expect(eSuperClass.getEOperations().toArray()).toEqual([eOperation2])

        expect(eClass.getEAllOperations().toArray()).toEqual([eOperation2, eOperation1])
        expect(eClass.getEOperations().toArray()).toEqual([eOperation1])

        eClass.getESuperTypes().remove(eSuperClass)

        expect(eClass.getEAllOperations().toArray()).toEqual([eOperation1])
        expect(eClass.getEOperations().toArray()).toEqual([eOperation1])
    })

    test("eAllContainments", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)

        const eReference0 = new EReferenceExt()
        eReference0.setName("ref0")
        const eReference1 = new EReferenceExt()
        eReference1.setName("ref1")
        eReference1.setContainment(true)
        const eReference2 = new EReferenceExt()
        eReference2.setName("ref2")
        eReference2.setContainment(true)

        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eReference0, eReference1]))
        eSuperClass.getEStructuralFeatures().add(eReference2)

        expect(eClass.getEAllContainments().toArray()).toEqual([eReference2, eReference1])
    })

    test("eContainmentsFeatures", () => {
        const eClass = new EClassExt()

        const eReference0 = new EReferenceExt()
        eReference0.setName("ref0")
        const eReference1 = new EReferenceExt()
        eReference1.setName("ref1")
        eReference1.setContainment(true)
        const eReference2 = new EReferenceExt()
        eReference2.setName("ref2")

        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eReference0, eReference1, eReference2]))

        expect(eClass.getEContainmentFeatures().toArray()).toEqual([eReference1])
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eReference0, eReference2])
    })

    test("eContainmentsFeaturesInherited", () => {
        const eSuperClass = new EClassExt()
        // containment ref of the super class
        const eSuperContainment = new EReferenceExt()
        eSuperContainment.setName("superContainment")
        eSuperContainment.setContainment(true)
        // cross ref of the super class
        const eSuperCrossRef = new EReferenceExt()
        eSuperCrossRef.setName("superCrossRef")
        // container ref of the super class : neither containment nor cross reference
        const eSuperContainer = new EReferenceExt()
        eSuperContainer.setName("superContainer")
        eSuperContainment.setEOpposite(eSuperContainer)
        eSuperContainer.setEOpposite(eSuperContainment)
        eSuperClass.getEStructuralFeatures().addAll(new ImmutableEList([eSuperContainment, eSuperCrossRef, eSuperContainer]))

        const eClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)
        const eContainment = new EReferenceExt()
        eContainment.setName("containment")
        eContainment.setContainment(true)
        const eCrossRef = new EReferenceExt()
        eCrossRef.setName("crossRef")
        eClass.getEStructuralFeatures().addAll(new ImmutableEList([eCrossRef, eContainment]))

        // like EMF, the subsets are computed from all structural features, inherited ones included
        expect(eClass.getEContainmentFeatures().toArray()).toEqual([eSuperContainment, eContainment])
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eSuperCrossRef, eCrossRef])
        expect(eSuperClass.getEContainmentFeatures().toArray()).toEqual([eSuperContainment])
        expect(eSuperClass.getECrossReferenceFeatures().toArray()).toEqual([eSuperCrossRef])
        // the subsets are consistent with the all lists
        expect(eClass.getEContainmentFeatures().toArray()).toEqual(eClass.getEAllContainments().toArray())
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual(eClass.getEAllCrossReferences().toArray())
    })

    test("eContainmentsFeaturesInvalidation", () => {
        const eSuperClass = new EClassExt()
        const eSuperContainment = new EReferenceExt()
        eSuperContainment.setName("superContainment")
        eSuperContainment.setContainment(true)
        const eSuperCrossRef = new EReferenceExt()
        eSuperCrossRef.setName("superCrossRef")
        eSuperClass.getEStructuralFeatures().addAll(new ImmutableEList([eSuperContainment, eSuperCrossRef]))

        const eClass = new EClassExt()
        const eContainment = new EReferenceExt()
        eContainment.setName("containment")
        eContainment.setContainment(true)
        eClass.getEStructuralFeatures().add(eContainment)

        // compute the subsets before the super type is set
        expect(eClass.getEContainmentFeatures().toArray()).toEqual([eContainment])
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([])
        expect(eClass.getEAllContainments().toArray()).toEqual([eContainment])
        expect(eClass.getEAllCrossReferences().toArray()).toEqual([])

        // add the super type : caches must be invalidated
        eClass.getESuperTypes().add(eSuperClass)
        expect(eClass.getEContainmentFeatures().toArray()).toEqual([eSuperContainment, eContainment])
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eSuperCrossRef])
        expect(eClass.getEAllContainments().toArray()).toEqual([eSuperContainment, eContainment])
        expect(eClass.getEAllCrossReferences().toArray()).toEqual([eSuperCrossRef])

        // add a feature to the super type : sub class caches must be invalidated
        const eOtherSuperCrossRef = new EReferenceExt()
        eOtherSuperCrossRef.setName("otherSuperCrossRef")
        eSuperClass.getEStructuralFeatures().add(eOtherSuperCrossRef)
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eSuperCrossRef, eOtherSuperCrossRef])
        expect(eClass.getEAllCrossReferences().toArray()).toEqual([eSuperCrossRef, eOtherSuperCrossRef])

        // add a cross reference to the class itself
        const eCrossRef = new EReferenceExt()
        eCrossRef.setName("crossRef")
        eClass.getEStructuralFeatures().add(eCrossRef)
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eSuperCrossRef, eOtherSuperCrossRef, eCrossRef])
        expect(eClass.getEAllCrossReferences().toArray()).toEqual([eSuperCrossRef, eOtherSuperCrossRef, eCrossRef])

        // remove the super type
        eClass.getESuperTypes().remove(eSuperClass)
        expect(eClass.getEContainmentFeatures().toArray()).toEqual([eContainment])
        expect(eClass.getECrossReferenceFeatures().toArray()).toEqual([eCrossRef])
        expect(eClass.getEAllContainments().toArray()).toEqual([eContainment])
        expect(eClass.getEAllCrossReferences().toArray()).toEqual([eCrossRef])
    })

    test("isSuperTypeOf", () => {
        const eClass = new EClassExt()
        const eOther = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)

        expect(eClass.isSuperTypeOf(eClass)).toBeTruthy()
        expect(eSuperClass.isSuperTypeOf(eClass)).toBeTruthy()
        expect(eClass.isSuperTypeOf(eSuperClass)).toBeFalsy()
        expect(eOther.isSuperTypeOf(eClass)).toBeFalsy()
    })

    test("getOverride", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)

        const mockOperation1 = mock<EOperation>()
        const mockOperation2 = mock<EOperation>()
        const operation1 = instance(mockOperation1)
        const operation2 = instance(mockOperation2)

        eClass.getEOperations().add(operation1)
        eSuperClass.getEOperations().add(operation2)

        when(mockOperation1.isOverrideOf(operation2)).thenReturn(true)
        expect(eClass.getOverride(operation2)).toBe(operation1)
    })

    test("eClassEClass", () => {
        expect(getEcorePackage().getEClass()).toEqual(getEcoreFactory().createEClass().eClass())
    })
})

describe("EClassExt diamond", () => {
    test("features inherited twice are kept once", () => {
        const f = getEcoreFactory()
        const a = f.createEClass()
        a.setName("A")
        const aName = f.createEAttribute()
        aName.setName("name")
        aName.setEType(getEcorePackage().getEString())
        aName.setID(true)
        a.getEStructuralFeatures().add(aName)
        const aRef = f.createEReference()
        aRef.setName("ref")
        aRef.setEType(a)
        aRef.setContainment(true)
        a.getEStructuralFeatures().add(aRef)
        const aOp = f.createEOperation()
        aOp.setName("op")
        a.getEOperations().add(aOp)

        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        const bAttr = f.createEAttribute()
        bAttr.setName("b")
        b.getEStructuralFeatures().add(bAttr)

        const c = f.createEClass()
        c.setName("C")
        c.getESuperTypes().add(a)
        const cAttr = f.createEAttribute()
        cAttr.setName("c")
        c.getEStructuralFeatures().add(cAttr)

        const d = f.createEClass()
        d.setName("D")
        d.getESuperTypes().add(b)
        d.getESuperTypes().add(c)
        const dAttr = f.createEAttribute()
        dAttr.setName("d")
        d.getEStructuralFeatures().add(dAttr)

        expect(d.getEAllStructuralFeatures().toArray()).toEqual([aName, aRef, bAttr, cAttr, dAttr])
        expect(d.getEAllAttributes().toArray()).toEqual([aName, bAttr, cAttr, dAttr])
        expect(d.getEAllReferences().toArray()).toEqual([aRef])
        expect(d.getEAllContainments().toArray()).toEqual([aRef])
        expect(d.getEAllOperations().toArray()).toEqual([aOp])
        expect(d.getEAllSuperTypes().toArray()).toEqual([a, b, c])
        expect(d.getFeatureCount()).toBe(5)
        expect(d.getEIDAttribute()).toBe(aName)
        expect(dAttr.getFeatureID()).toBe(4)
        expect(d.getFeatureID(cAttr)).toBe(3)
        expect(d.getEStructuralFeature(3)).toBe(cAttr)
        expect(d.getEStructuralFeatureFromName("c")).toBe(cAttr)
    })
})

describe("EClassExt invalidation", () => {
    // the features by name and the overrides are derived from all the features and operations: a
    // modification of a super type, read before, invalidates them in the sub class
    test("features by name and overrides invalidated by a super type", () => {
        const eClass = new EClassExt()
        const eSuperClass = new EClassExt()
        eClass.getESuperTypes().add(eSuperClass)
        expect(eClass.getEStructuralFeatureFromName("a")).toBeNull()
        const mockOperation = mock<EOperation>()
        const eOperation = instance(mockOperation)
        eClass.getEOperations().add(eOperation)
        expect(eClass.getOverride(eOperation)).toBeNull()

        const eAttribute = new EAttributeExt()
        eAttribute.setName("a")
        eSuperClass.getEStructuralFeatures().add(eAttribute)
        expect(eClass.getEStructuralFeatureFromName("a")).toBe(eAttribute)

        const mockSuperOperation = mock<EOperation>()
        const eSuperOperation = instance(mockSuperOperation)
        when(mockOperation.isOverrideOf(eSuperOperation)).thenReturn(true)
        eSuperClass.getEOperations().add(eSuperOperation)
        expect(eClass.getOverride(eSuperOperation)).toBe(eOperation)
    })
    // setContainment and setName of a feature invalidate the caches of its class, as EMF
    // EReferenceImpl.setContainment and EStructuralFeatureImpl.setName: the class kept a reference made
    // a containment after a read as a cross reference, and found a renamed feature by its old name only
    // (soft.go audit C04)
    test("featureChangesInvalidateCaches", () => {
        const f = getEcoreFactory()
        const c = f.createEClass()
        c.setName("C")
        const sub = f.createEClass()
        sub.setName("Sub")
        sub.getESuperTypes().add(c)
        const d = f.createEClass()
        d.setName("D")
        const r = f.createEReference()
        r.setName("ref")
        r.setEType(d)
        c.getEStructuralFeatures().add(r)
        const a = f.createEAttribute()
        a.setName("attr")
        a.setEType(getEcorePackage().getEString())
        c.getEStructuralFeatures().add(a)
        for (const eClass of [c, sub]) {
            expect(eClass.getEContainmentFeatures().size()).toBe(0)
            expect(eClass.getECrossReferenceFeatures().size()).toBe(1)
            expect(eClass.getEAllContainments().size()).toBe(0)
            expect(eClass.getEStructuralFeatureFromName("attr")).toBe(a)
        }

        r.setContainment(true)
        a.setName("renamed")
        for (const eClass of [c, sub]) {
            expect(eClass.getEContainmentFeatures().size(), eClass.getName()).toBe(1)
            expect(eClass.getECrossReferenceFeatures().size(), eClass.getName()).toBe(0)
            expect(eClass.getEAllContainments().size(), eClass.getName()).toBe(1)
            expect(eClass.getEAllCrossReferences().size(), eClass.getName()).toBe(0)
            expect(eClass.getEStructuralFeatureFromName("renamed"), eClass.getName()).toBe(a)
            expect(eClass.getEStructuralFeatureFromName("attr"), eClass.getName()).toBeNull()
        }
    })
})

// newCycleClass returns a class with one attribute and one operation, both named after the class
function newCycleClass(name: string): [EClassExt, EAttribute, EOperation] {
    const eClass = new EClassExt()
    eClass.setName(name)
    const eAttribute = new EAttributeExt()
    eAttribute.setName(name + "Attribute")
    eClass.getEStructuralFeatures().add(eAttribute)
    const eOperation = new EOperationExt()
    eOperation.setName(name + "Operation")
    eClass.getEOperations().add(eOperation)
    return [eClass, eAttribute, eOperation]
}

// readDerived reads every value derived from the super types of eClass
function readDerived(eClass: EClass) {
    eClass.getEAllSuperTypes()
    eClass.getEAllStructuralFeatures()
    eClass.getEAllAttributes()
    eClass.getEAllReferences()
    eClass.getEAllContainments()
    eClass.getEAllCrossReferences()
    eClass.getEAllOperations()
    eClass.getEContainmentFeatures()
    eClass.getECrossReferenceFeatures()
    eClass.getEIDAttribute()
    eClass.getFeatureCount()
    eClass.getOperationCount()
    eClass.getEStructuralFeatureFromName("")
    eClass.isSuperTypeOf(eClass)
}

describe("EClassExt super types cycle", () => {
    // A class among its own super types is invalid, but neither its modification nor the reads of
    // its derived values recurse without end: the class inherits from itself nothing more than it has.
    test("self", () => {
        const [eClass, eAttribute, eOperation] = newCycleClass("a")
        readDerived(eClass)

        eClass.getESuperTypes().add(eClass)
        readDerived(eClass)
        expect(eClass.getEAllSuperTypes().toArray()).toEqual([eClass])
        expect(eClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute])
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute])
        expect(eClass.getEAllOperations().toArray()).toEqual([eOperation])
        expect(eClass.getFeatureID(eAttribute)).toBe(0)

        // modified in the cycle
        const eAttribute2 = new EAttributeExt()
        eAttribute2.setName("aAttribute2")
        eClass.getEStructuralFeatures().add(eAttribute2)
        eAttribute2.setID(true)
        expect(eClass.getEAllAttributes().toArray()).toEqual([eAttribute, eAttribute2])
        expect(eClass.getEIDAttribute()).toBe(eAttribute2)

        // the cycle removed
        eClass.getESuperTypes().remove(eClass)
        expect(eClass.getEAllSuperTypes().isEmpty()).toBeTruthy()
        expect(eClass.getEAllStructuralFeatures().toArray()).toEqual([eAttribute, eAttribute2])
    })

    // a -> b -> a, and c -> a: every class of the cycle or above it is read and modified in any order
    describe.each([
        ["a first", [0, 1, 2]],
        ["b first", [1, 0, 2]],
        ["c first", [2, 1, 0]]
    ])("two classes, %s", (_, order) => {
        test("read, modified, cycle removed", () => {
            const [a, aAttribute] = newCycleClass("a")
            const [b, bAttribute] = newCycleClass("b")
            const [c, cAttribute] = newCycleClass("c")
            const classes = [a, b, c]
            c.getESuperTypes().add(a)
            a.getESuperTypes().add(b)
            for (const i of order) {
                readDerived(classes[i])
            }

            // the edge closing the cycle, added once the values are built
            b.getESuperTypes().add(a)
            for (const i of order) {
                readDerived(classes[i])
            }
            expect(a.getEAllSuperTypes().contains(b)).toBeTruthy()
            expect(b.getEAllSuperTypes().contains(a)).toBeTruthy()
            expect(c.getEAllSuperTypes().contains(a)).toBeTruthy()
            expect(c.getEAllSuperTypes().contains(b)).toBeTruthy()
            expect(c.getEAllStructuralFeatures().contains(cAttribute)).toBeTruthy()

            // modified in the cycle: the sub classes are invalidated
            const aAttribute2 = new EAttributeExt()
            aAttribute2.setName("aAttribute2")
            a.getEStructuralFeatures().add(aAttribute2)
            expect(c.getEAllAttributes().contains(aAttribute2)).toBeTruthy()
            expect(c.getEStructuralFeatureFromName("aAttribute2")).toBe(aAttribute2)

            // the cycle removed: the values are the ones of an acyclic hierarchy again
            b.getESuperTypes().remove(a)
            expect(c.getEAllSuperTypes().toArray()).toEqual([b, a])
            expect(c.getEAllStructuralFeatures().toArray()).toEqual([bAttribute, aAttribute, aAttribute2, cAttribute])
            expect(c.getFeatureID(cAttribute)).toBe(3)
            expect(b.getEAllSuperTypes().isEmpty()).toBeTruthy()
        })
    })

    // the cycle closed by the first add, before any value is built
    test("closed before any read", () => {
        const [a] = newCycleClass("a")
        const [b] = newCycleClass("b")
        a.getESuperTypes().add(b)
        b.getESuperTypes().add(a)
        readDerived(b)
        readDerived(a)
        expect(a.isSuperTypeOf(b)).toBeTruthy()
        expect(b.isSuperTypeOf(a)).toBeTruthy()
    })
})

describe("EClassExt super types lattice", () => {
    // Each class of a lattice inherits from the two classes before it: a modification of the first
    // one reaches the last one through an exponential number of paths, and invalidates each class
    // once. The modification is synchronous: a timeout cannot interrupt it, the elapsed time is
    // checked instead.
    test("a modification visits each class once", () => {
        const classes: EClassExt[] = []
        for (let i = 0; i < 64; i++) {
            const eClass = new EClassExt()
            for (const j of [i - 1, i - 2]) {
                if (j >= 0) {
                    eClass.getESuperTypes().add(classes[j])
                }
            }
            classes.push(eClass)
        }
        const last = classes[classes.length - 1]
        expect(last.getEAllSuperTypes().size()).toBe(63)

        const start = performance.now()
        const eAttribute = new EAttributeExt()
        eAttribute.setName("attribute")
        classes[0].getEStructuralFeatures().add(eAttribute)
        expect(last.getEAllAttributes().toArray()).toEqual([eAttribute])
        expect(performance.now() - start).toBeLessThan(1000)
    })
})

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

describe("EOperation isOverrideOf", () => {
    // isOverrideOf threw, and with it getOverride for a class of two operations (soft.ts audit D03)
    const f = getEcoreFactory()
    const ecore = getEcorePackage()
    const newOperation = (eClass: EClass, name: string, ...types: any[]): EOperation => {
        const o = f.createEOperation()
        o.setName(name)
        for (const t of types) {
            const p = f.createEParameter()
            p.setName("p")
            p.setEType(t)
            o.getEParameters().add(p)
        }
        eClass.getEOperations().add(o)
        return o
    }
    const newClasses = () => {
        const a = f.createEClass()
        a.setName("A")
        const b = f.createEClass()
        b.setName("B")
        b.getESuperTypes().add(a)
        return { a, b }
    }

    test("same name and parameter types in a sub class", () => {
        const { a, b } = newClasses()
        const o1 = newOperation(a, "op", ecore.getEInt())
        const o2 = newOperation(b, "op", ecore.getEInt())
        expect(o2.isOverrideOf(o1)).toBeTruthy()
        expect(o1.isOverrideOf(o2)).toBeFalsy()
        expect(b.getOverride(o1)).toBe(o2)
        expect(o2.eInvoke(ecore.getEOperation_IsOverrideOf_EOperation(), new ImmutableEList([o1]))).toBe(true)
    })

    test("other name, parameter types or class", () => {
        const { a, b } = newClasses()
        const o1 = newOperation(a, "op", ecore.getEInt())
        expect(newOperation(b, "other", ecore.getEInt()).isOverrideOf(o1)).toBeFalsy()
        expect(newOperation(b, "op", ecore.getEString()).isOverrideOf(o1)).toBeFalsy()
        expect(newOperation(b, "op").isOverrideOf(o1)).toBeFalsy()
        const c = f.createEClass()
        expect(newOperation(c, "op", ecore.getEInt()).isOverrideOf(o1)).toBeFalsy()
    })

    test("getOverride of two operations", () => {
        const { a, b } = newClasses()
        const o1 = newOperation(a, "op")
        const o2 = newOperation(b, "op")
        newOperation(b, "other")
        expect(b.getOverride(o1)).toBe(o2)
        expect(a.getOverride(o1)).toBeNull()
    })
})
