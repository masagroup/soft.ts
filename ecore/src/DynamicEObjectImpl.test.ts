// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { anything, instance, mock, when } from "ts-mockito"
import { describe, expect, test } from "vitest"
import {
    DynamicEObjectImpl,
    EAdapter,
    EAttribute,
    EClass,
    EFactory,
    EList,
    EObject,
    EObjectInternal,
    EPackage,
    EReference,
    EResourceImpl,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    ImmutableEList,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

describe("DynamicEObjectImpl", () => {
    test("constructor", () => {
        const o = new DynamicEObjectImpl()
        expect(o).not.toBeNull()
        expect(o.eClass()).toBe(getEcorePackage().getEObject())
    })

    test("mockClass", () => {
        const o = new DynamicEObjectImpl()
        const mockClass = mock<EClass>()
        const mockAdapters = mock<EList<EAdapter>>()
        const eClass = instance(mockClass)
        const eAdapters = instance(mockAdapters)
        when(mockClass.getFeatureCount()).thenReturn(0)
        when(mockClass.eAdapters()).thenReturn(eAdapters)
        when(mockAdapters.add(anything())).thenReturn(true)
        o.setEClass(eClass)
        expect(o.eClass()).toBe(eClass)
    })

    test("eClass", () => {
        const o = new DynamicEObjectImpl()
        const c = getEcoreFactory().createEClass()
        o.setEClass(c)
        expect(o.eClass()).toBe(c)
    })

    test("getSet", () => {
        const c = getEcoreFactory().createEClass()
        const a = getEcoreFactory().createEAttribute()
        c.getEStructuralFeatures().add(a)

        const o = new DynamicEObjectImpl()
        o.setEClass(c)
        expect(o.eClass()).toBe(c)
        expect(o.eGet(a)).toBeNull()

        o.eSet(a, 1)
        expect(o.eGet(a)).toBe(1)
    })

    test("unset", () => {
        const c = getEcoreFactory().createEClass()
        const a = getEcoreFactory().createEAttribute()
        c.getEStructuralFeatures().add(a)

        const o = new DynamicEObjectImpl()
        o.setEClass(c)
        expect(o.eClass()).toBe(c)
        expect(o.eGet(a)).toBeNull()

        o.eUnset(a)
        expect(o.eGet(a)).toBe(null)
    })

    test("falsyDefaultValue", async () => {
        const c = getEcoreFactory().createEClass()
        const a = getEcoreFactory().createEAttribute()
        a.setEType(getEcorePackage().getEBoolean())
        a.setDefaultValueLiteral("false")
        c.getEStructuralFeatures().add(a)

        const o = new DynamicEObjectImpl()
        o.setEClass(c)
        expect(o.eGet(a)).toBe(false)
        expect(await o.eGetFromIDAsync(c.getFeatureID(a), true)).toBe(false)
    })

    test("container", () => {
        const r1 = getEcoreFactory().createEReference()
        r1.setContainment(true)
        r1.setName("ref")

        const r2 = getEcoreFactory().createEReference()
        r2.setEOpposite(r1)
        r2.setName("parent")

        const c1 = getEcoreFactory().createEClass()
        c1.getEStructuralFeatures().add(r1)

        const c2 = getEcoreFactory().createEClass()
        c2.getEStructuralFeatures().add(r2)

        const o1 = new DynamicEObjectImpl()
        o1.setEClass(c1)

        const o2 = new DynamicEObjectImpl()
        o2.setEClass(c2)

        expect(o2.eIsSet(r2)).toBeFalsy()
        expect(o1.eIsSet(r1)).toBeFalsy()

        o2.eSet(r2, o1)
        expect(o2.eGet(r2)).toBe(o1)
        expect(o2.eGetResolve(r2, false)).toBe(o1)
        expect(o1.eGet(r1)).toBe(o2)
        expect(o1.eGetResolve(r1, false)).toBe(o2)
        expect(o2.eIsSet(r2)).toBeTruthy()
        expect(o1.eIsSet(r1)).toBeTruthy()

        o2.eUnset(r2)
        expect(o2.eGet(r2)).toBeNull()
        expect(o1.eGet(r1)).toBeNull()
        expect(o2.eIsSet(r2)).toBeFalsy()
        expect(o1.eIsSet(r1)).toBeFalsy()
    })

    test("proxy", () => {
        const c1 = getEcoreFactory().createEClass()
        const c2 = getEcoreFactory().createEClass()
        const c3 = getEcoreFactory().createEClass()

        const r1 = getEcoreFactory().createEReference()
        r1.setContainment(true)
        r1.setName("r1")
        r1.setLowerBound(0)
        r1.setUpperBound(-1)
        r1.setEType(c2)

        const r3 = getEcoreFactory().createEReference()
        r3.setName("r3")
        r3.setEType(c2)
        r3.setResolveProxies(true)

        c1.getEStructuralFeatures().add(r1)
        c1.setName("c1")

        c2.setName("c2")

        c3.getEStructuralFeatures().add(r3)
        c3.setName("c3")

        // model - a container object with two children and another object
        // with one of these child reference
        const o1 = new DynamicEObjectImpl()
        o1.setEClass(c1)

        const o1c1 = new DynamicEObjectImpl()
        o1c1.setEClass(c2)

        const o1c2 = new DynamicEObjectImpl()
        o1c2.setEClass(c2)

        expect(o1.eGet(r1)).not.toBeNull()
        const o1cs = o1.eGet(r1) as EList<EObject>
        o1cs.addAll(new ImmutableEList<EObject>([o1c1, o1c2]))

        const o3 = new DynamicEObjectImpl()
        o3.setEClass(c3)

        // add to resource to enable proxy resolution
        const resource = new EResourceImpl()
        resource.setURI(new URI("file:///" + __dirname + "/r.txt"))
        resource.eContents().addAll(new ImmutableEList<EObject>([o1, o3]))

        const resourceSet = new EResourceSetImpl()
        resourceSet.getResources().add(resource)

        const oproxy = new DynamicEObjectImpl()
        oproxy.eSetProxyURI(new URI("file:///" + __dirname + "/r.txt#//@r1.1"))

        expect(o3.eIsSet(r3)).toBeFalsy()

        o3.eSet(r3, oproxy)
        expect(o3.eGetResolve(r3, false)).toBe(oproxy)
        expect(o3.eGetResolve(r3, true)).toBe(o1c2)
        expect(o3.eIsSet(r3)).toBeTruthy()

        o3.eUnset(r3)
        expect(o3.eGet(r3)).toBeNull()
        expect(o3.eIsSet(r3)).toBeFalsy()
    })

    test("eFeatureID and eDynamicIsSet", () => {
        const factory = getEcoreFactory()
        const pkg = factory.createEPackage()
        const cls = factory.createEClass()
        cls.setName("TestClass")
        const attr = factory.createEAttribute()
        attr.setName("name")
        attr.setEType(getEcorePackage().getEString())
        cls.getEStructuralFeatures().add(attr)
        pkg.getEClassifiers().add(cls)

        const obj = new DynamicEObjectImpl()
        obj.setEClass(cls)

        expect(obj.eFeatureID(attr)).toBe(0)
        expect(obj.eIsSet(attr)).toBe(false)

        obj.eSet(attr, "val")
        expect(obj.eIsSet(attr)).toBe(true)

        obj.eUnset(attr)
        expect(obj.eIsSet(attr)).toBe(false)
    })
})

// a class with a many reference resolving proxies
function newDynamicManyClasses(): { eClass: EClass; refs: EReference } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("p")
    ePackage.setNsURI("http://p")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("C")
    ePackage.getEClassifiers().add(eClass)
    const refs = f.createEReference()
    refs.setName("refs")
    refs.setEType(eClass)
    refs.setUpperBound(UNBOUNDED_MULTIPLICITY)
    eClass.getEStructuralFeatures().add(refs)
    return { eClass, refs }
}

// an object of a resource whose many reference holds a proxy to the target of another resource
function newProxyHolder(): { target: EObject; proxy: EObject; eObject: EObject; refs: EReference } {
    const { eClass, refs } = newDynamicManyClasses()
    const eFactory = eClass.getEPackage()!.getEFactoryInstance()
    const rs = new EResourceSetImpl()
    const target = eFactory.create(eClass)
    rs.createResource(new URI("target.xml")).eContents().add(target)

    const eObject = eFactory.create(eClass)
    const proxy = eFactory.create(eClass) as EObjectInternal
    proxy.eSetProxyURI(new URI("target.xml#/0"))
    ;(eObject.eGet(refs) as EList<EObject>).add(proxy)
    rs.createResource(new URI("source.xml")).eContents().add(eObject)
    return { target, proxy, eObject, refs }
}

describe("DynamicEObject many features", () => {
    // eGetResolve of a many reference without resolve does not resolve its proxies, as the
    // generated getters
    test("getManyWithoutResolve", () => {
        const { target, proxy, eObject, refs } = newProxyHolder()
        const unresolved = eObject.eGetResolve(refs, false) as EList<EObject>
        expect(unresolved.get(0)).toBe(proxy)
        expect(unresolved.indexOf(proxy)).toBe(0)
        expect((eObject.eGet(refs) as EList<EObject>).get(0)).toBe(target)
    })

    // without resolve, the list is not resolved even when it is created by the get
    test("getManyWithoutResolveFirst", () => {
        const { eClass, refs } = newDynamicManyClasses()
        const eObject = eClass.getEPackage()!.getEFactoryInstance().create(eClass)
        const unresolved = eObject.eGetResolve(refs, false) as EList<EObject>
        const resolved = eObject.eGet(refs) as EList<EObject>
        expect(unresolved).not.toBe(resolved)
        const proxy = eClass.getEPackage()!.getEFactoryInstance().create(eClass) as EObjectInternal
        proxy.eSetProxyURI(new URI("target.xml#/0"))
        unresolved.add(proxy)
        expect(resolved.size()).toBe(1)
    })

    test("getManyWithoutResolveAsync", async () => {
        const { target, proxy, eObject, refs } = newProxyHolder()
        const unresolved = (await eObject.eGetResolveAsync(refs, false)) as EList<EObject>
        expect(unresolved.get(0)).toBe(proxy)
        expect(((await eObject.eGetAsync(refs)) as EList<EObject>).get(0)).toBe(target)
    })
})

class DynamicMetaModel {
    bookStoreEPackage: EPackage
    bookStoreEFactory: EFactory
    bookStoreEClass: EClass
    bookStoreOwner: EAttribute
    bookStoreLocation: EAttribute
    bookStoreBooks: EReference
    bookEClass: EClass
    bookName: EAttribute
    bookISBN: EAttribute

    constructor() {
        /*
         * Create EClass instance to model BookStore class
         */
        this.bookStoreEClass = getEcoreFactory().createEClass()

        /*
         * Create EClass instance to model Book class
         */
        this.bookEClass = getEcoreFactory().createEClass()

        /*
         * Instantiate EPackage and provide unique URI
         * to identify this package
         */
        this.bookStoreEFactory = getEcoreFactory().createEFactory()

        this.bookStoreEPackage = getEcoreFactory().createEPackage()
        this.bookStoreEPackage.setName("BookStorePackage")
        this.bookStoreEPackage.setNsPrefix("bookStore")
        this.bookStoreEPackage.setNsURI("http:///cothis.ibthis.dynamic.example.bookstore.ecore")
        this.bookStoreEPackage.setEFactoryInstance(this.bookStoreEFactory)

        /*
         * Create attributes for BookStore class as specified in the model
         */
        this.bookStoreOwner = getEcoreFactory().createEAttribute()
        this.bookStoreOwner.setName("owner")
        this.bookStoreOwner.setEType(getEcorePackage().getEString())

        this.bookStoreLocation = getEcoreFactory().createEAttribute()
        this.bookStoreLocation.setName("location")
        this.bookStoreLocation.setEType(getEcorePackage().getEString())

        this.bookStoreBooks = getEcoreFactory().createEReference()
        this.bookStoreBooks.setName("books")
        this.bookStoreBooks.setEType(this.bookEClass)
        this.bookStoreBooks.setUpperBound(UNBOUNDED_MULTIPLICITY)
        this.bookStoreBooks.setContainment(true)

        /*
         * Create attributes for Book class as defined in the model
         */
        this.bookName = getEcoreFactory().createEAttribute()
        this.bookName.setName("name")
        this.bookName.setEType(getEcorePackage().getEString())

        this.bookISBN = getEcoreFactory().createEAttribute()
        this.bookISBN.setName("isbn")
        this.bookISBN.setEType(getEcorePackage().getEInt())

        /*
         * Add owner, location and books attributes/references
         * to BookStore class
         */
        this.bookStoreEClass.getEStructuralFeatures().add(this.bookStoreOwner)
        this.bookStoreEClass.getEStructuralFeatures().add(this.bookStoreLocation)
        this.bookStoreEClass.getEStructuralFeatures().add(this.bookStoreBooks)

        /*
         * Add name and isbn attributes to Book class
         */
        this.bookEClass.getEStructuralFeatures().add(this.bookName)
        this.bookEClass.getEStructuralFeatures().add(this.bookISBN)

        /*
         * Place BookStore and Book classes in bookStoreEPackage
         */
        this.bookStoreEPackage.getEClassifiers().add(this.bookStoreEClass)
        this.bookStoreEPackage.getEClassifiers().add(this.bookEClass)
    }
}

class DynamicModel {
    mm: DynamicMetaModel
    bookObject: EObject
    bookStoreObject: EObject

    constructor(mm: DynamicMetaModel) {
        this.mm = mm

        const bookFactoryInstance = mm.bookStoreEPackage.getEFactoryInstance()
        /*
         * Create dynamic instance of BookStoreEClass and BookEClass
         */
        this.bookObject = bookFactoryInstance.create(mm.bookEClass)
        this.bookStoreObject = bookFactoryInstance.create(mm.bookStoreEClass)

        /*
         * Set the values of bookStoreObject attributes
         */
        this.bookStoreObject.eSet(mm.bookStoreOwner, "David Brown")
        this.bookStoreObject.eSet(mm.bookStoreLocation, "Street#12, Top Town, NY")
        const allBooks = this.bookStoreObject.eGet(mm.bookStoreBooks) as EList<EObject>
        allBooks.add(this.bookObject)

        /*
         * Set the values of bookObject attributes
         */
        this.bookObject.eSet(mm.bookName, "Harry Potter and the Deathly Hallows")
        this.bookObject.eSet(mm.bookISBN, 157221)
    }
}

describe("DynamicModel", () => {
    test("instance", () => {
        const mm = new DynamicMetaModel()
        const m = new DynamicModel(mm)

        expect(mm.bookStoreEClass).toBe(m.bookStoreObject.eClass())
        expect(mm.bookEClass).toBe(m.bookObject.eClass())
        /*
         * Read/Get the values of bookStoreObject attributes
         */
        expect(m.bookStoreObject.eGet(mm.bookStoreOwner)).toBe("David Brown")
        expect(m.bookStoreObject.eGet(mm.bookStoreLocation)).toBe("Street#12, Top Town, NY")

        /*
         * Read/Get the values of bookObject attributes
         */
        expect(m.bookObject.eGet(mm.bookName)).toBe("Harry Potter and the Deathly Hallows")
        expect(m.bookObject.eGet(mm.bookISBN)).toBe(157221)
    })
})

describe("ecore go parity", () => {
    test("dynamic attribute set to default is not set", () => {
        const { p, c, y1 } = model()
        const o = p.getEFactoryInstance().create(c)
        o.eSet(y1, 0)
        expect(o.eIsSet(y1)).toBe(false)
    })
})
