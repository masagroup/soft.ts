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
    AbstractEAdapter,
    EClass,
    EcoreUtils,
    EList,
    ENotification,
    EObject,
    EObjectInternal,
    EObjectImpl,
    EOPPOSITE_FEATURE_BASE,
    EReference,
    EResourceImpl,
    EResourceSetImpl,
    EventType,
    getEcoreFactory,
    getEcorePackage,
    UNBOUNDED_MULTIPLICITY,
    URI
} from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

// a class whose static features no generated method handles: its class has one attribute
class Unhandled extends EObjectImpl {
    constructor(private _eStaticClass: EClass) {
        super()
    }

    eStaticClass(): EClass {
        return this._eStaticClass
    }
}

// A static feature that the generated eSetFromID, eIsSetFromID or eUnsetFromID of a class does not
// handle, an unchangeable feature such as the package of a classifier or the derived attributes of
// a class, throws: it recursed between eSet and eSetFromID until the stack overflowed. A malformed
// XMI document setting such a feature failed decoding with a RangeError.
describe("AbstractEObject unhandled static feature", () => {
    test.each([
        ["ePackage", getEcorePackage().getEClassifier_EPackage()],
        ["eAllAttributes", getEcorePackage().getEClass_EAllAttributes()]
    ])("%s", (_, feature) => {
        const eClass = getEcoreFactory().createEClass()
        expect(() => eClass.eSet(feature, null)).toThrow(new Error("The feature '" + feature.getName() + "' cannot be set"))
        expect(() => eClass.eUnset(feature)).toThrow(new Error("The feature '" + feature.getName() + "' cannot be unset"))
    })

    test("isSet", () => {
        const eStaticClass = getEcoreFactory().createEClass()
        const eAttribute = getEcoreFactory().createEAttribute()
        eAttribute.setName("attribute")
        eAttribute.setEType(getEcorePackage().getEString())
        eStaticClass.getEStructuralFeatures().add(eAttribute)
        const eObject = new Unhandled(eStaticClass)
        expect(() => eObject.eIsSet(eAttribute)).toThrow(new Error("The feature 'attribute' cannot be checked"))
        expect(() => eObject.eSet(eAttribute, "value")).toThrow(new Error("The feature 'attribute' cannot be set"))
        expect(() => eObject.eUnset(eAttribute)).toThrow(new Error("The feature 'attribute' cannot be unset"))
    })
})

// Parent.children / Parent.child are containments whose opposite is Child.parent / Child.single
function createModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("cf")
    ePackage.setNsURI("http://cf")

    const parentClass = f.createEClass()
    parentClass.setName("Parent")
    const childClass = f.createEClass()
    childClass.setName("Child")

    const children = f.createEReference()
    children.setName("children")
    children.setContainment(true)
    children.setUpperBound(-1)
    children.setEType(childClass)
    parentClass.getEStructuralFeatures().add(children)

    const child = f.createEReference()
    child.setName("child")
    child.setContainment(true)
    child.setEType(childClass)
    parentClass.getEStructuralFeatures().add(child)

    const parent = f.createEReference()
    parent.setName("parent")
    parent.setEType(parentClass)
    childClass.getEStructuralFeatures().add(parent)

    const single = f.createEReference()
    single.setName("single")
    single.setEType(parentClass)
    childClass.getEStructuralFeatures().add(single)

    children.setEOpposite(parent)
    parent.setEOpposite(children)
    child.setEOpposite(single)
    single.setEOpposite(child)

    ePackage.getEClassifiers().add(parentClass)
    ePackage.getEClassifiers().add(childClass)
    return { ePackage, parentClass, childClass, children, child, parent, single }
}

describe("eContainmentFeature", () => {
    test("bidirectional many containment", () => {
        const { ePackage, parentClass, childClass, children, parent } = createModel()
        const p = ePackage.getEFactoryInstance().create(parentClass)
        const c = ePackage.getEFactoryInstance().create(childClass)
        ;(p.eGet(children) as EList<EObject>).add(c)
        expect(c.eContainer()).toBe(p)
        expect(c.eContainmentFeature()).toBe(children)
        expect(c.eContainingFeature()).toBe(children)

        c.eSet(parent, null)
        expect(c.eContainer()).toBeNull()
        expect(c.eContainmentFeature()).toBeNull()
    })

    test("bidirectional single containment set from the container side", () => {
        const { ePackage, parentClass, childClass, child } = createModel()
        const p = ePackage.getEFactoryInstance().create(parentClass)
        const c = ePackage.getEFactoryInstance().create(childClass)
        p.eSet(child, c)
        expect(c.eContainer()).toBe(p)
        expect(c.eContainmentFeature()).toBe(child)
    })

    test("bidirectional single containment set from the child side", () => {
        const { ePackage, parentClass, childClass, child, single } = createModel()
        const p = ePackage.getEFactoryInstance().create(parentClass)
        const c = ePackage.getEFactoryInstance().create(childClass)
        c.eSet(single, p)
        expect(p.eGet(child)).toBe(c)
        expect(c.eContainmentFeature()).toBe(child)
    })
})

describe("ecore go parity", () => {
    test("eDerivedFeatureID keeps the id of a container that is not a super type", () => {
        const { p, c, x, y, y1 } = model()
        const o = p.getEFactoryInstance().create(c) as any
        expect(o.eDerivedFeatureID(y, 0)).toBe(c.getFeatureID(y1))
        const other = getEcoreFactory().createEClass()
        expect(o.eDerivedFeatureID(other, 0)).toBe(0)
        expect(o.eDerivedFeatureID(x, 0)).toBe(0)
    })
})

// C has the super types X and Y: the features of Y have an id in C greater than their id in Y
function createInheritanceModel() {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("mi")
    ePackage.setNsURI("http://mi")

    const x = f.createEClass()
    x.setName("X")
    const x1 = f.createEAttribute()
    x1.setName("x1")
    x1.setEType(getEcorePackage().getEString())
    x.getEStructuralFeatures().add(x1)

    const y = f.createEClass()
    y.setName("Y")
    const kids = f.createEReference()
    kids.setName("kids")
    kids.setContainment(true)
    kids.setUpperBound(-1)
    y.getEStructuralFeatures().add(kids)
    const friends = f.createEReference()
    friends.setName("friends")
    friends.setUpperBound(-1)
    y.getEStructuralFeatures().add(friends)

    const c = f.createEClass()
    c.setName("C")
    c.getESuperTypes().add(x)
    c.getESuperTypes().add(y)

    const z = f.createEClass()
    z.setName("Z")
    const parent = f.createEReference()
    parent.setName("parent")
    parent.setEType(c)
    z.getEStructuralFeatures().add(parent)
    const fans = f.createEReference()
    fans.setName("fans")
    fans.setUpperBound(-1)
    fans.setEType(c)
    z.getEStructuralFeatures().add(fans)

    kids.setEType(z)
    friends.setEType(z)
    friends.setEOpposite(fans)
    fans.setEOpposite(friends)

    for (const eClass of [x, y, c, z]) ePackage.getEClassifiers().add(eClass)
    return { ePackage, x, y, c, z, x1, kids, friends, fans }
}

describe("multiple inheritance", () => {
    test("feature ids", () => {
        const { ePackage, c, y, kids } = createInheritanceModel()
        expect(y.getFeatureID(kids)).toBe(0)
        expect(c.getFeatureID(kids)).toBe(1)
        const o = ePackage.getEFactoryInstance().create(c)
        expect((o as any).eFeatureID(kids)).toBe(1)
    })

    test("containment declared in the second super type", () => {
        const { ePackage, c, z, x1, kids } = createInheritanceModel()
        const o = ePackage.getEFactoryInstance().create(c)
        const kid = ePackage.getEFactoryInstance().create(z)

        const notifications: ENotification[] = []
        o.eAdapters().add(
            new (class extends AbstractEAdapter {
                notifyChanged(n: ENotification) {
                    notifications.push(n)
                }
            })()
        )
        ;(o.eGet(kids) as EList<EObject>).add(kid)

        expect(kid.eContainer()).toBe(o)
        expect(kid.eContainmentFeature()).toBe(kids)
        expect(notifications.map((n) => [n.getEventType(), n.getFeature()])).toEqual([[EventType.ADD, kids]])
        expect(notifications[0].getFeature()).not.toBe(x1)
        expect(o.eContents().toArray()).toEqual([kid])

        // remove through the container feature of the child
        const other = ePackage.getEFactoryInstance().create(c)
        ;(other.eGet(kids) as EList<EObject>).add(kid)
        expect(kid.eContainer()).toBe(other)
        expect((o.eGet(kids) as EList<EObject>).isEmpty()).toBeTruthy()
    })

    test("opposite declared in the second super type", () => {
        const { ePackage, c, z, friends, fans } = createInheritanceModel()
        const o = ePackage.getEFactoryInstance().create(c)
        const fan = ePackage.getEFactoryInstance().create(z)

        // from Z: the opposite (friends) has id 1 in Y but 2 in C
        ;(fan.eGet(fans) as EList<EObject>).add(o)
        expect((o.eGet(friends) as EList<EObject>).toArray()).toEqual([fan])

        ;(fan.eGet(fans) as EList<EObject>).remove(o)
        expect((o.eGet(friends) as EList<EObject>).isEmpty()).toBeTruthy()

        // from C
        ;(o.eGet(friends) as EList<EObject>).add(fan)
        expect((fan.eGet(fans) as EList<EObject>).toArray()).toEqual([o])
    })
})

// a dynamic class Node with a containment children and its container parent
function newNodeClass(): { eClass: EClass; children: EReference; parent: EReference } {
    const f = getEcoreFactory()
    const ePackage = f.createEPackage()
    ePackage.setName("p")
    ePackage.setNsURI("http://p")
    ePackage.setEFactoryInstance(f.createEFactory())
    const eClass = f.createEClass()
    eClass.setName("Node")
    ePackage.getEClassifiers().add(eClass)
    const children = f.createEReference()
    children.setName("children")
    children.setEType(eClass)
    children.setContainment(true)
    children.setUpperBound(UNBOUNDED_MULTIPLICITY)
    const parent = f.createEReference()
    parent.setName("parent")
    parent.setEType(eClass)
    children.setEOpposite(parent)
    parent.setEOpposite(children)
    eClass.getEStructuralFeatures().add(children)
    eClass.getEStructuralFeatures().add(parent)
    return { eClass, children, parent }
}

describe("recursive containment", () => {
    const { eClass, children, parent } = newNodeClass()
    const newNode = () => eClass.getEPackage()!.getEFactoryInstance()!.create(eClass)

    test("container set to the object itself", () => {
        const a = newNode()
        expect(() => a.eSet(parent, a)).toThrow("Recursive containment not allowed")
        expect(a.eContainer()).toBeNull()
        expect(a.eResource()).toBeNull()
    })

    test("container set to a content", () => {
        const a = newNode()
        const b = newNode()
        const c = newNode()
        b.eSet(parent, a)
        c.eSet(parent, b)
        expect(() => a.eSet(parent, c)).toThrow("Recursive containment not allowed")
        expect(a.eContainer()).toBeNull()
        expect(c.eContainer()).toBe(b)
        expect([...a.eAllContents()]).toEqual([b, c])
    })

    test("isAncestor of null", () => {
        expect(EcoreUtils.isAncestor(newNode(), null)).toBe(false)
    })

    test("isAncestor ends on an existing cycle", () => {
        // isAncestor only reads eContainer(): stubs make the cycles without the rest of the model
        const stub = (): { eContainer: () => EObject | null; container: EObject | null } => {
            const o = { container: null as EObject | null, eContainer: () => o.container }
            return o
        }
        const asEObject = (o: object) => o as unknown as EObject
        const other = asEObject(stub())
        // a contains itself
        const a = stub()
        a.container = asEObject(a)
        expect(EcoreUtils.isAncestor(other, asEObject(a))).toBe(false)
        // d and e contain each other, c is in d: the cycle does not go through c
        const c = stub()
        const d = stub()
        const e = stub()
        d.container = asEObject(e)
        e.container = asEObject(d)
        c.container = asEObject(d)
        expect(EcoreUtils.isAncestor(other, asEObject(c))).toBe(false)
        expect(EcoreUtils.isAncestor(asEObject(e), asEObject(c))).toBe(true)
    })

    // a containment cycle built through the containment lists, which EMF does not refuse either:
    // eResource ends, as EMF's eInternalResource
    test("eResource ends on a cycle", () => {
        // a contains itself
        const a = newNode()
        ;(a.eGet(children) as EList<EObject>).add(a)
        expect(a.eResource()).toBeNull()
        // b and c contain each other, d is in c: the cycle does not go through d
        const b = newNode()
        const c = newNode()
        const d = newNode()
        ;(b.eGet(children) as EList<EObject>).add(c)
        ;(c.eGet(children) as EList<EObject>).add(b)
        ;(c.eGet(children) as EList<EObject>).add(d)
        expect(b.eResource()).toBeNull()
        expect(c.eResource()).toBeNull()
        expect(d.eResource()).toBeNull()
    })

    // a resource is found through the containers, as before
    test("eResource through the containers", () => {
        const r = new EResourceImpl()
        const a = newNode()
        const b = newNode()
        const c = newNode()
        r.eContents().add(a)
        ;(a.eGet(children) as EList<EObject>).add(b)
        ;(b.eGet(children) as EList<EObject>).add(c)
        expect(c.eResource()).toBe(r)
    })

    test("container set to another branch", () => {
        const root = newNode()
        const a = newNode()
        const b = newNode()
        a.eSet(parent, root)
        b.eSet(parent, root)
        b.eSet(parent, a)
        expect(b.eContainer()).toBe(a)
        expect((root.eGet(children) as EList<EObject>).toArray()).toEqual([a])
    })
})

// a recorder of the notifications of an object
function recordNotifications(o: EObject): ENotification[] {
    const notifications: ENotification[] = []
    o.eAdapters().add(
        new (class extends AbstractEAdapter {
            notifyChanged(n: ENotification) {
                notifications.push(n)
            }
        })()
    )
    return notifications
}

describe("dynamic single reference", () => {
    // a dynamic single reference with an inverse set to its current value notifies the "touch" SET,
    // as EMF InternalSettingDelegateSingleEObject.dynamicSet and the dynamic attributes
    test("set to its current value notifies SET", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        ePackage.setEFactoryInstance(f.createEFactory())
        const node = f.createEClass()
        node.setName("Node")
        ePackage.getEClassifiers().add(node)
        const child = f.createEReference()
        child.setName("child")
        child.setEType(node)
        child.setContainment(true)
        node.getEStructuralFeatures().add(child)
        const friend = f.createEReference()
        friend.setName("friend")
        friend.setEType(node)
        friend.setEOpposite(friend)
        node.getEStructuralFeatures().add(friend)

        for (const reference of [child, friend]) {
            const o = ePackage.getEFactoryInstance().create(node)
            const value = ePackage.getEFactoryInstance().create(node)
            o.eSet(reference, value)
            const notifications = recordNotifications(o)

            o.eSet(reference, value)
            expect(notifications.length).toBe(1)
            const n = notifications[0]
            expect(n.getEventType()).toBe(EventType.SET)
            expect(n.getFeature()).toBe(reference)
            expect(n.getOldValue()).toBe(value)
            expect(n.getNewValue()).toBe(value)
            expect(o.eGet(reference)).toBe(value)
        }
    })
})

describe("proxy container", () => {
    // resolving a proxy container notifies a RESOLVE only for a container reference of the object (a
    // containment with an opposite), as EMF: a containment without opposite has no feature of the
    // object to notify
    test("resolving it notifies only for a container reference", () => {
        const f = getEcoreFactory()
        const ePackage = f.createEPackage()
        ePackage.setEFactoryInstance(f.createEFactory())
        const node = f.createEClass()
        node.setName("Node")
        ePackage.getEClassifiers().add(node)
        for (const name of ["first", "second"]) {
            const kids = f.createEReference()
            kids.setName(name)
            kids.setEType(node)
            kids.setUpperBound(UNBOUNDED_MULTIPLICITY)
            kids.setContainment(true)
            node.getEStructuralFeatures().add(kids)
        }
        const resourceSet = new EResourceSetImpl()
        const resource = resourceSet.createResource(new URI("file:///container.xml"))!
        const container = ePackage.getEFactoryInstance().create(node)
        resource.eContents().add(container)

        for (const featureID of [0, 1]) {
            const proxy = ePackage.getEFactoryInstance().create(node) as EObjectInternal
            proxy.eSetProxyURI(new URI("file:///container.xml#/"))
            const o = ePackage.getEFactoryInstance().create(node) as EObjectInternal
            o.eSetInternalResource(resource)
            o.eSetInternalContainer(proxy, EOPPOSITE_FEATURE_BASE - featureID)
            const notifications = recordNotifications(o)

            expect(o.eContainer()).toBe(container)
            expect(notifications).toEqual([])
        }
    })
})
