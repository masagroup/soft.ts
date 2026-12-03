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
    BasicEList,
    EList,
    EObject,
    EResourceImpl,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    IncrementalIDManager,
    URI,
    UUIDManager
} from "./internal.js"

describe("EResourceImpl id index", () => {
    // lookups follow ids that change, and objects attached or detached after the first lookup
    test("getEObject by id follows the model", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        const add = (value: string): EObject => {
            const o = ePackage.getEFactoryInstance().create(item)
            o.eSet(id, value)
            resource.eContents().add(o)
            return o
        }
        for (let i = 0; i < 3; i++) add("id" + i)

        const first = resource.eContents().get(0)
        expect(resource.getEObject("id0")).toBe(first)

        first.eSet(id, "renamed")
        expect(resource.getEObject("renamed")).toBe(first)
        expect(resource.getEObject("id0")).toBeNull()

        const added = add("added")
        expect(resource.getEObject("added")).toBe(added)
        resource.eContents().remove(added)
        expect(resource.getEObject("added")).toBeNull()
        expect(resource.getEObject("unknown")).toBeNull()
    })

    // a miss on a tree whose classes declare no id attribute does not rescan it, until an object with
    // an id attribute is attached
    test("getEObject scans a tree without id attribute once", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const named = factory.createEClass()
        named.setName("Named")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        named.getEStructuralFeatures().add(name)
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(named)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        for (let i = 0; i < 3; i++) {
            const o = ePackage.getEFactoryInstance().create(named)
            o.eSet(name, "n" + i)
            resource.eContents().add(o)
        }
        const internals = resource as any

        expect(resource.getEObject("n1")).toBeNull()
        expect(internals._idless).toBeTruthy()
        const scanned = internals._idIndex
        expect(resource.getEObject("n2")).toBeNull()
        expect(internals._idIndex).toBe(scanned)

        const late = ePackage.getEFactoryInstance().create(item)
        late.eSet(id, "late")
        resource.eContents().add(late)
        expect(internals._idless).toBeFalsy()
        expect(resource.getEObject("late")).toBe(late)
        late.eSet(id, "renamed")
        expect(resource.getEObject("renamed")).toBe(late)
    })

    // while loading, an object attached before its id is set is found by its id: the index, filled
    // as the objects are attached, missed it until the end of the load, and a decoder attaching an
    // object before setting its id attribute left the references to it unresolved (soft.go audit
    // D07). Once rescanned, a miss does not rescan again until an object without id is attached.
    test("getEObject while loading finds an id set after the attach", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("ids")
        ePackage.setNsPrefix("ids")
        ePackage.setNsURI("urn:ids")
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new (class extends EResourceImpl {
            loading(isLoading: boolean): void {
                this.setLoading(isLoading)
            }
        })()
        const add = (value: string | null): EObject => {
            const o = ePackage.getEFactoryInstance().create(item)
            if (value) o.eSet(id, value)
            resource.eContents().add(o)
            return o
        }
        add("id0")
        resource.loading(true)
        expect(resource.getEObject("id0"), "the first lookup builds the index").not.toBeNull()

        const late = add(null)
        late.eSet(id, "late")
        expect(resource.getEObject("late")).toBe(late)

        const scanned = (resource as any)._idIndex
        expect(resource.getEObject("forward")).toBeNull()
        expect((resource as any)._idIndex, "a miss did not rescan").toBe(scanned)
        add("indexed")
        expect(resource.getEObject("forward")).toBeNull()
        expect((resource as any)._idIndex, "an object attached with its id is indexed").toBe(scanned)
        resource.loading(false)
    })

    // a resource with an id manager finds its objects by their intrinsic ids too, as EMF
    // XMLResourceImpl.getEObjectByID, which falls back to the id attributes when its map misses:
    // getURIFragment gives the intrinsic id first, which the manager does not know, and the
    // resource asked the manager only (soft.go audit D08)
    test.each([["uuid"], ["incremental"]])("getEObject with an id manager %s finds the intrinsic ids", (kind) => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        const item = factory.createEClass()
        item.setName("Item")
        const id = factory.createEAttribute()
        id.setName("id")
        id.setEType(getEcorePackage().getEString())
        id.setID(true)
        item.getEStructuralFeatures().add(id)
        ePackage.getEClassifiers().add(item)
        const resource = new EResourceImpl()
        const manager = kind == "uuid" ? new UUIDManager() : new IncrementalIDManager()
        resource.setObjectIDManager(manager)

        const a = ePackage.getEFactoryInstance().create(item)
        resource.eContents().add(a)
        a.eSet(id, "a")
        expect(resource.getURIFragment(a)).toBe("a")
        expect(resource.getEObject("a"), "id set after the attach").toBe(a)

        const b = ePackage.getEFactoryInstance().create(item)
        b.eSet(id, "b")
        resource.eContents().add(b)
        b.eSet(id, "b2")
        expect(resource.getEObject("b2"), "new id").toBe(b)
        expect(resource.getEObject("b"), "old id").toBeNull()

        // the ids of the manager still find their objects
        expect(resource.getEObject(kind == "uuid" ? manager.getID(a).toCanonical() : String(manager.getID(a)))).toBe(a)
    })
})

describe("AbstractEList addUnique", () => {
    // addUnique appends without the duplicate check add makes on a unique list
    test("addUnique", () => {
        const l = new BasicEList<number>([], true)
        l.add(1)
        expect(l.add(1)).toBeFalsy()
        l.addUnique(2)
        expect(l.toArray()).toEqual([1, 2])
    })
})

describe("XMLDecoder long list", () => {
    // a long many-valued feature loads every item, in document order
    test("loads a long list in order", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("long")
        ePackage.setNsPrefix("long")
        ePackage.setNsURI("urn:long")
        const root = factory.createEClass()
        root.setName("Root")
        const item = factory.createEClass()
        item.setName("Item")
        const name = factory.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        item.getEStructuralFeatures().add(name)
        const items = factory.createEReference()
        items.setName("items")
        items.setEType(item)
        items.setContainment(true)
        items.setUpperBound(-1)
        root.getEStructuralFeatures().add(items)
        ePackage.getEClassifiers().add(root)
        ePackage.getEClassifiers().add(item)

        const n = 2000
        let document = `<?xml version="1.0" encoding="UTF-8"?>\n<long:Root xmlns:long="urn:long">\n`
        for (let i = 0; i < n; i++) document += `  <items name="item${i}"/>\n`
        document += "</long:Root>\n"

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const resource = rs.createResource(new URI("long.xml"))
        resource.loadFromString(document)
        expect(resource.getErrors().isEmpty()).toBeTruthy()
        const list = resource.eContents().get(0).eGet(items) as EList<EObject>
        expect(list.size()).toBe(n)
        expect(list.get(0).eGet(name)).toBe("item0")
        expect(list.get(n - 1).eGet(name)).toBe("item" + (n - 1))
    })

    // a long many-valued data type feature loads every value, in document order
    test("loads a long data type list in order", () => {
        const factory = getEcoreFactory()
        const ePackage = factory.createEPackage()
        ePackage.setName("tags")
        ePackage.setNsPrefix("tags")
        ePackage.setNsURI("urn:tags")
        const root = factory.createEClass()
        root.setName("Root")
        const tags = factory.createEAttribute()
        tags.setName("tags")
        tags.setEType(getEcorePackage().getEString())
        tags.setUpperBound(-1)
        root.getEStructuralFeatures().add(tags)
        ePackage.getEClassifiers().add(root)

        const n = 2000
        let document = `<?xml version="1.0" encoding="UTF-8"?>\n<tags:Root xmlns:tags="urn:tags">\n`
        for (let i = 0; i < n; i++) document += `  <tags>tag${i}</tags>\n`
        document += "</tags:Root>\n"

        const rs = new EResourceSetImpl()
        rs.getPackageRegistry().registerPackage(ePackage)
        const resource = rs.createResource(new URI("tags.xml"))
        resource.loadFromString(document)
        expect(resource.getErrors().isEmpty()).toBeTruthy()
        const list = resource.eContents().get(0).eGet(tags) as EList<string>
        expect(list.size()).toBe(n)
        expect(list.get(0)).toBe("tag0")
        expect(list.get(n - 1)).toBe("tag" + (n - 1))
    })
})
