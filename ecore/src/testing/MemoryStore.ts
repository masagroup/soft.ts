// *****************************************************************************
// Copyright(c) 2026 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Collection, EObject, EStore, EStructuralFeature } from "../internal.js"

// MemoryStore is an EStore keeping the values in maps, recording the calls it receives.
export class MemoryStore implements EStore {
    values = new Map<EObject, Map<EStructuralFeature, any>>()
    containers = new Map<EObject, [EObject, EStructuralFeature]>()
    calls: string[] = []

    private featureValues(object: EObject): Map<EStructuralFeature, any> {
        let m = this.values.get(object)
        if (!m) {
            m = new Map()
            this.values.set(object, m)
        }
        return m
    }

    private list(object: EObject, feature: EStructuralFeature): any[] {
        const m = this.featureValues(object)
        let l = m.get(feature)
        if (!l) {
            l = []
            m.set(feature, l)
        }
        return l
    }

    addRoot(object: EObject): void {
        this.calls.push("addRoot")
    }
    removeRoot(object: EObject): void {
        this.calls.push("removeRoot")
    }
    get(object: EObject, feature: EStructuralFeature, index: number): any {
        this.calls.push("get")
        if (feature.isMany()) {
            return this.list(object, feature)[index]
        }
        const m = this.featureValues(object)
        return m.has(feature) ? m.get(feature) : feature.getDefaultValue()
    }
    set(object: EObject, feature: EStructuralFeature, index: number, value: any, needResult: boolean): any {
        this.calls.push("set")
        if (feature.isMany() && index >= 0) {
            const l = this.list(object, feature)
            const old = l[index]
            l[index] = value
            return old
        }
        const m = this.featureValues(object)
        const old = m.get(feature)
        m.set(feature, value)
        return old
    }
    isSet(object: EObject, feature: EStructuralFeature): boolean {
        const m = this.featureValues(object)
        return feature.isMany() ? this.list(object, feature).length > 0 : m.has(feature)
    }
    unSet(object: EObject, feature: EStructuralFeature): void {
        this.calls.push("unSet")
        this.featureValues(object).delete(feature)
    }
    isEmpty(object: EObject, feature: EStructuralFeature): boolean {
        return this.list(object, feature).length == 0
    }
    size(object: EObject, feature: EStructuralFeature): number {
        return this.list(object, feature).length
    }
    contains(object: EObject, feature: EStructuralFeature, value: any): boolean {
        return this.list(object, feature).includes(value)
    }
    indexOf(object: EObject, feature: EStructuralFeature, value: any): number {
        return this.list(object, feature).indexOf(value)
    }
    lastIndexOf(object: EObject, feature: EStructuralFeature, value: any): number {
        return this.list(object, feature).lastIndexOf(value)
    }
    add(object: EObject, feature: EStructuralFeature, index: number, value: any): void {
        this.calls.push("add")
        this.list(object, feature).splice(index, 0, value)
    }
    addAll(object: EObject, feature: EStructuralFeature, index: number, collection: Collection<any>): void {
        this.calls.push("addAll")
        this.list(object, feature).splice(index, 0, ...collection.toArray())
    }
    remove(object: EObject, feature: EStructuralFeature, index: number, needResult: boolean): any {
        this.calls.push("remove")
        return this.list(object, feature).splice(index, 1)[0]
    }
    move(object: EObject, feature: EStructuralFeature, sourceIndex: number, targetIndex: number, needResult: boolean): any {
        this.calls.push("move")
        const l = this.list(object, feature)
        const [e] = l.splice(sourceIndex, 1)
        l.splice(targetIndex, 0, e)
        return e
    }
    clear(object: EObject, feature: EStructuralFeature): void {
        this.calls.push("clear")
        this.featureValues(object).set(feature, [])
    }
    setContainer(object: EObject, container: EObject, feature: EStructuralFeature): void {
        this.calls.push("setContainer")
        this.containers.set(object, [container, feature])
    }
    getContainer(object: EObject): [EObject | null, EStructuralFeature | null] {
        return this.containers.get(object) ?? [null, null]
    }
    toArray(object: EObject, feature: EStructuralFeature): any[] {
        return [...this.list(object, feature)]
    }
}
