// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { afterEach, describe, expect, test } from "vitest"
import {
    checkSameImplementation,
    DynamicEObjectImpl,
    EClass,
    EcoreUtils,
    EFactory,
    EFactoryExt,
    EList,
    EObject,
    EObjectFactory,
    EPackage,
    EPackageRegistryImpl,
    EReference,
    EResourceSetImpl,
    getEcoreFactory,
    getEcorePackage,
    getObjectFactory,
    getRegistryFactory,
    setImplementationChecks,
    URI
} from "./internal.js"
import { model } from "./testing/GoParityEcore.js"

describe("EFactoryExt", () => {
    test("createFromString and convertToString handles boolean, number, Date, Uint8Array", () => {
        const factory = new EFactoryExt()
        const pkg = getEcoreFactory().createEPackage()
        factory.setEPackage(pkg)

        const boolType = getEcoreFactory().createEDataType()
        boolType.setName("EBoolean")
        boolType.setInstanceTypeName("boolean")
        pkg.getEClassifiers().add(boolType)

        expect(factory.createFromString(boolType, "true")).toBe(true)
        expect(factory.createFromString(boolType, "false")).toBe(false)
        expect(factory.createFromString(boolType, "TRUE")).toBe(true)
        expect(factory.createFromString(boolType, "fAlSe")).toBe(false)
        // EMF: nothing but true or false, though go strconv.ParseBool takes them
        for (const literal of ["1", "0", "t", "T", "f", "F", "", "yes"]) {
            expect(() => factory.createFromString(boolType, literal)).toThrow(`the value '${literal}' is not a valid literal of 'EBoolean'`)
        }
        expect(factory.convertToString(boolType, true)).toBe("true")
        expect(factory.convertToString(boolType, false)).toBe("false")

        const numType = getEcoreFactory().createEDataType()
        numType.setName("EDouble")
        numType.setInstanceTypeName("double")
        pkg.getEClassifiers().add(numType)

        expect(factory.createFromString(numType, "42.5")).toBe(42.5)
        expect(factory.convertToString(numType, 42.5)).toBe("42.5")

        const dateType = getEcoreFactory().createEDataType()
        dateType.setName("EDate")
        dateType.setInstanceTypeName("Date")
        pkg.getEClassifiers().add(dateType)

        const dateStr = "2026-09-12T00:00:00.000Z"
        const dateVal = factory.createFromString(dateType, dateStr)
        expect(dateVal instanceof Date).toBe(true)
        expect(factory.convertToString(dateType, dateVal)).toBe(dateStr)

        const bytesType = getEcoreFactory().createEDataType()
        bytesType.setName("EByteArray")
        bytesType.setInstanceTypeName("Uint8Array")
        pkg.getEClassifiers().add(bytesType)

        // hexadecimal, as EMF and soft.go: every byte comes back, none is lost to a text encoding
        const bytes = factory.createFromString(bytesType, "0001fF")
        expect(bytes).toEqual(new Uint8Array([0, 1, 255]))
        expect(factory.convertToString(bytesType, new Uint8Array([0, 1, 255]))).toBe("0001FF")
        expect(factory.createFromString(bytesType, factory.convertToString(bytesType, new Uint8Array([0, 1, 255])))).toEqual(
            new Uint8Array([0, 1, 255])
        )
        expect(() => factory.createFromString(bytesType, "hello")).toThrow("the value 'hello' is not a valid literal of 'EByteArray'")
    })
})

describe("ecore go parity", () => {
    test("invalid literal throws", () => {
        const { p, y } = model()
        const f = getEcoreFactory()
        const dt = f.createEDataType()
        dt.setName("T")
        dt.setInstanceTypeName("int")
        p.getEClassifiers().add(dt)
        expect(() => p.getEFactoryInstance().createFromString(dt, "12x")).toThrow()
    })

    test("factory literals", () => {
        const { f, p } = model()
        const create = (typeName: string, literal: string) => {
            const dt = f.createEDataType()
            dt.setName("T" + p.getEClassifiers().size())
            dt.setInstanceTypeName(typeName)
            p.getEClassifiers().add(dt)
            return p.getEFactoryInstance().createFromString(dt, literal)
        }
        for (const t of ["int", "int64", "int32", "int16", "int8", "uint64", "float64", "float32", "bool", "java.util.Date"]) {
            expect(() => create(t, "12x"), t).toThrow(/not a valid literal/)
        }
        expect(create("int", "12")).toBe(12)
        expect(create("int64", "-12")).toBe(-12n)
        expect(() => create("int8", "128")).toThrow()
        expect(() => create("uint64", "-1")).toThrow()
        expect(create("float64", "1.5e3")).toBe(1500)
        expect(create("float64", "-Inf")).toBe(-Infinity)
        expect(create("float64", "NaN")).toBeNaN()
        expect(() => create("float32", "1e39")).toThrow()
        // soft.go EFactoryExt reads a boolean as EMF: true or false in any case, not the other strconv.ParseBool literals
        expect(create("bool", "TRUE")).toBe(true)
        expect(create("bool", "False")).toBe(false)
        expect(() => create("bool", "T")).toThrow(/not a valid literal/)
        expect(() => create("bool", "0")).toThrow(/not a valid literal/)
        expect(() => create("bool", "yes")).toThrow()
    })

    // the unsigned, byte, character, rune and date types of a dynamic package are converted both ways
    test("more factory literals", () => {
        const { f, p } = model()
        const dataType = (typeName: string) => {
            const dt = f.createEDataType()
            dt.setName("T" + p.getEClassifiers().size())
            dt.setInstanceTypeName(typeName)
            p.getEClassifiers().add(dt)
            return dt
        }
        const factory = p.getEFactoryInstance()
        const date = new Date(Date.UTC(2026, 11, 3, 10, 11, 12, 345))
        for (const [typeName, literal, value] of [
            ["uint", "7", 7],
            ["uint32", "4294967295", 4294967295],
            ["uint16", "65535", 65535],
            ["uint8", "255", 255],
            ["byte", "-1", 255],
            ["java.lang.Byte", "12", 12],
            ["char", "65", 65],
            ["java.lang.Character", "66", 66],
            ["rune", "233", 233],
            ["*time/time.Time", "2026-12-03T10:11:12.345Z", date],
            ["java.util.Date", "2026-12-03T10:11:12.345Z", date]
        ] as [string, string, any][]) {
            const dt = dataType(typeName)
            expect(factory.createFromString(dt, literal), typeName).toEqual(value)
            expect(factory.convertToString(dt, value), typeName).toBe(literal)
        }
        // a character literal, as EMF
        expect(factory.createFromString(dataType("char"), "a")).toBe(97)
        expect(factory.createFromString(dataType("rune"), "é")).toBe(233)
        // the date layouts of EcoreFactory EDate, an empty date is null
        expect(factory.createFromString(dataType("*time/time.Time"), "2026-12-03")).toEqual(new Date(Date.UTC(2026, 11, 3)))
        expect(factory.createFromString(dataType("*time/time.Time"), "")).toBeNull()
        // invalid literals throw
        for (const [typeName, literal] of [
            ["uint", "-1"],
            ["uint32", "4294967296"],
            ["uint16", "x"],
            ["uint8", "256"],
            ["byte", "256"],
            ["char", "256"],
            ["rune", ""],
            ["java.util.Date", "03/12/2026"]
        ]) {
            expect(() => factory.createFromString(dataType(typeName), literal), typeName).toThrow(/not a valid literal/)
        }
        // another type is not supported; a value of another type is printed, as EMF toString
        const other = dataType("unknown")
        expect(() => factory.createFromString(other, "x")).toThrow(
            `data type '${other.getName()}' (instance type 'unknown') is not supported`
        )
        expect(factory.convertToString(other, "value")).toBe("value")
    })
})

// a package shared by two implementations: Container contains many Items, Item references an Item
class Model {
    ePackage: EPackage
    container: EClass
    item: EClass
    items: EReference
    other: EReference
    owner: EReference

    constructor() {
        const f = getEcoreFactory()
        this.ePackage = f.createEPackage()
        this.ePackage.setName("shared")
        this.ePackage.setNsPrefix("shared")
        this.ePackage.setNsURI("urn:shared")
        this.container = f.createEClass()
        this.container.setName("Container")
        this.item = f.createEClass()
        this.item.setName("Item")
        const name = f.createEAttribute()
        name.setName("name")
        name.setEType(getEcorePackage().getEString())
        this.item.getEStructuralFeatures().add(name)
        this.items = f.createEReference()
        this.items.setName("items")
        this.items.setEType(this.item)
        this.items.setContainment(true)
        this.items.setUpperBound(-1)
        this.container.getEStructuralFeatures().add(this.items)
        this.owner = f.createEReference()
        this.owner.setName("owner")
        this.owner.setEType(this.container)
        this.owner.setEOpposite(this.items)
        this.items.setEOpposite(this.owner)
        this.item.getEStructuralFeatures().add(this.owner)
        this.other = f.createEReference()
        this.other.setName("other")
        this.other.setEType(this.item)
        this.item.getEStructuralFeatures().add(this.other)
        this.ePackage.getEClassifiers().add(this.container)
        this.ePackage.getEClassifiers().add(this.item)
    }
}

// one implementation: objects tell which factory built them
class ImplementationFactory extends EFactoryExt {
    constructor(
        ePackage: EPackage,
        readonly name: string
    ) {
        super()
        this.setSharedEPackage(ePackage)
    }

    create(eClass: EClass): EObject {
        if (this.getEPackage() != eClass.getEPackage()) throw new Error("invalid class")
        const o = new ImplementationObject(this)
        o.setEClass(eClass)
        return o
    }
}

class ImplementationObject extends DynamicEObjectImpl implements EObjectFactory {
    constructor(private _factory: EFactory) {
        super()
    }

    eFactory(): EFactory {
        return this._factory
    }
}

describe("shared package", () => {
    afterEach(() => setImplementationChecks(false))

    test("registry factories", () => {
        const m = new Model()
        const a = new ImplementationFactory(m.ePackage, "a")
        const b = new ImplementationFactory(m.ePackage, "b")
        const parent = new EPackageRegistryImpl()
        const registry = new EPackageRegistryImpl(parent)

        // the factory instance of the package by default
        registry.registerPackage(m.ePackage)
        expect(registry.getFactory("urn:shared")).toBe(m.ePackage.getEFactoryInstance())

        // a registered factory comes first
        registry.registerFactory(a)
        expect(registry.getFactory("urn:shared")).toBe(a)

        // unregistering the package keeps the factory
        registry.unregisterPackage(m.ePackage)
        expect(registry.getPackage("urn:shared")).toBeNull()
        expect(registry.getFactory("urn:shared")).toBe(a)

        // a factory registered in the delegate is found
        registry.unregisterFactory(a)
        expect(registry.getFactory("urn:shared")).toBeNull()
        parent.putFactory("urn:shared", b)
        expect(registry.getFactory("urn:shared")).toBe(b)
        parent.removeFactory("urn:shared")
        expect(registry.getFactory("urn:shared")).toBeNull()

        // a factory without package can not be registered by its package
        expect(() => registry.registerFactory(new EFactoryExt())).toThrow("the factory has no package")

        // the global registry is untouched
        expect(getRegistryFactory(null!, m.ePackage)).toBe(m.ePackage.getEFactoryInstance())
        expect(getRegistryFactory(registry, m.ePackage)).toBe(m.ePackage.getEFactoryInstance())
    })

    test("setSharedEPackage", () => {
        const m = new Model()
        const instance = m.ePackage.getEFactoryInstance()
        const a = new ImplementationFactory(m.ePackage, "a")
        expect(a.getEPackage()).toBe(m.ePackage)
        // the package keeps its factory instance
        expect(m.ePackage.getEFactoryInstance()).toBe(instance)
        expect(instance.getEPackage()).toBe(m.ePackage)

        const o = a.create(m.item)
        expect(o.eClass()).toBe(m.item)
        expect(getObjectFactory(o)).toBe(a)
        // an object that does not tell: the factory instance of its package
        expect(getObjectFactory(instance.create(m.item))).toBe(instance)
    })

    test("copy keeps the implementation", () => {
        const m = new Model()
        const a = new ImplementationFactory(m.ePackage, "a")
        const container = a.create(m.container)
        const item = a.create(m.item)
        ;(container.eGet(m.items) as EList<EObject>).add(item)
        const copy = EcoreUtils.copy(container)
        expect(getObjectFactory(copy)).toBe(a)
        expect(getObjectFactory((copy.eGet(m.items) as EList<EObject>).get(0))).toBe(a)
    })

    test.each(["xml", "bin"])("%s round trip uses the factory of the registry", (ext) => {
        const m = new Model()
        const a = new ImplementationFactory(m.ePackage, "a")
        const b = new ImplementationFactory(m.ePackage, "b")
        const newResourceSet = (f: EFactory) => {
            const rs = new EResourceSetImpl()
            rs.getPackageRegistry().registerPackage(m.ePackage)
            rs.getPackageRegistry().registerFactory(f)
            return rs
        }

        const source = newResourceSet(a).createResource(new URI("source." + ext))
        const container = a.create(m.container)
        const items = container.eGet(m.items) as EList<EObject>
        items.add(a.create(m.item))
        items.add(a.create(m.item))
        items.get(0).eSet(m.other, items.get(1))
        source.eContents().add(container)
        const target = newResourceSet(b).createResource(new URI("target." + ext))
        if (ext == "xml") {
            target.loadFromString(source.saveToString())
        } else {
            target.loadFromBuffer(source.saveToBuffer()!)
        }
        expect(target.getErrors().isEmpty()).toBeTruthy()

        const loaded = target.eContents().get(0)
        expect(loaded.eClass()).toBe(m.container)
        expect(getObjectFactory(loaded)).toBe(b)
        const loadedItems = loaded.eGet(m.items) as EList<EObject>
        expect(loadedItems.size()).toBe(2)
        expect(getObjectFactory(loadedItems.get(0))).toBe(b)
        expect(loadedItems.get(0).eGet(m.other)).toBe(loadedItems.get(1))
    })

    test("mixing implementations", () => {
        const m = new Model()
        const a = new ImplementationFactory(m.ePackage, "a")
        const b = new ImplementationFactory(m.ePackage, "b")

        // off by default
        const container = a.create(m.container)
        ;(container.eGet(m.items) as EList<EObject>).add(b.create(m.item))
        checkSameImplementation(a.create(m.item), b.create(m.item))

        setImplementationChecks(true)
        // containment list
        expect(() => (container.eGet(m.items) as EList<EObject>).add(b.create(m.item))).toThrow(
            "cannot mix implementations of the package 'urn:shared'"
        )
        // container
        expect(() => b.create(m.item).eSet(m.owner, a.create(m.container))).toThrow("cannot mix implementations")
        // single reference
        expect(() => a.create(m.item).eSet(m.other, b.create(m.item))).toThrow("cannot mix implementations")
        // resource roots
        const resource = new EResourceSetImpl().createResource(new URI("mixed.xml"))
        resource.eContents().add(a.create(m.container))
        expect(() => resource.eContents().add(b.create(m.container))).toThrow("cannot mix implementations")
        // same implementation, or objects that do not tell
        ;(container.eGet(m.items) as EList<EObject>).add(a.create(m.item))
        a.create(m.item).eSet(m.other, m.ePackage.getEFactoryInstance().create(m.item))
        resource.eContents().add(a.create(m.container))
    })
})
