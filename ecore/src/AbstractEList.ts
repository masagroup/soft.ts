// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { Collection, EList, getNonDuplicates } from "./internal.js"

// the iterator of a list, a class of its own: a class expression in [Symbol.iterator] made a new
// class at each iteration, which V8 could not optimize
class EListIterator<E> implements Iterator<E> {
    private _cursor = 0
    private _list: AbstractEList<E>

    constructor(list: AbstractEList<E>) {
        this._list = list
    }

    next(): IteratorResult<E> {
        return this._cursor < this._list.size() ? { value: this._list.get(this._cursor++), done: false } : { value: undefined, done: true }
    }
}

export abstract class AbstractEList<E> implements EList<E> {
    protected _isUnique: boolean

    constructor(isUnique: boolean) {
        this._isUnique = isUnique
    }

    add(e: E): boolean {
        if (this._isUnique && this.contains(e)) {
            return false
        }
        this.doAdd(e)
        return true
    }

    // appends e without the duplicate scan add performs on a unique list, as EMF's
    // addUnique does for a caller that knows e is not there yet
    addUnique(e: E): void {
        this.doAdd(e)
    }

    addAll(c: Collection<E>): boolean {
        if (this._isUnique) {
            c = getNonDuplicates<E>(this, c)
            if (c.isEmpty()) return false
        }
        // the list changed when the collection was not empty
        return this.doAddAll(c)
    }

    // insertUnique inserts e at index without the scan for a duplicate that insert does, for a
    // caller that knows e is not there yet, as addUnique
    insertUnique(index: number, e: E): void {
        if (index < 0 || index > this.size()) throw new RangeError("Index out of bounds: index=" + index + " size=" + this.size())
        this.doInsert(index, e)
    }

    insert(index: number, e: E): boolean {
        if (index < 0 || index > this.size()) throw new RangeError("Index out of bounds: index=" + index + " size=" + this.size())
        if (this._isUnique && this.contains(e)) return false
        this.doInsert(index, e)
        return true
    }

    insertAll(index: number, c: Collection<E>): boolean {
        if (index < 0 || index > this.size()) throw new RangeError("Index out of bounds: index=" + index + " size=" + this.size())
        if (this._isUnique) {
            c = getNonDuplicates<E>(this, c)
            if (c.isEmpty()) return false
        }
        // the list changed when the collection was not empty
        return this.doInsertAll(index, c)
    }

    remove(e: E): boolean {
        const index = this.indexOf(e)
        if (index == -1) return false
        this.removeAt(index)
        return true
    }

    abstract removeAt(index: number): E

    removeAll(c: Collection<E>): boolean {
        let modified = false
        for (let i = this.size(); --i >= 0;) {
            if (c.contains(this.doGet(i))) {
                this.removeAt(i)
                modified = true
            }
        }
        return modified
    }

    retainAll(c: Collection<E>): boolean {
        let modified = false
        for (let i = this.size(); --i >= 0;) {
            if (!c.contains(this.doGet(i))) {
                this.removeAt(i)
                modified = true
            }
        }
        return modified
    }

    get(index: number): E {
        if (index < 0 || index >= this.size()) throw new RangeError("Index out of bounds: index=" + index + " size=" + this.size())
        return this.doGet(index)
    }

    set(index: number, e: E): E {
        if (index < 0 || index >= this.size()) throw new RangeError("Index out of bounds: index=" + index + " size=" + this.size())
        if (this._isUnique) {
            const currIndex = this.indexOf(e)
            if (currIndex >= 0 && currIndex != index) throw new Error("element already in list : uniqueness constraint is not respected")
        }
        return this.doSet(index, e)
    }

    indexOf(e: E): number {
        let index = 0
        for (const element of this) {
            if (element == e) return index
            else index++
        }
        return -1
    }

    move(newIndex: number, e: E): void {
        const oldIndex = this.indexOf(e)
        if (oldIndex == -1) throw new Error("Object not found")
        this.moveTo(oldIndex, newIndex)
    }

    abstract moveTo(from: number, to: number): E

    clear(): void {
        for (let i = this.size() - 1; i >= 0; i--) {
            this.removeAt(i)
        }
    }

    contains(e: E): boolean {
        return this.indexOf(e) != -1
    }

    isEmpty(): boolean {
        return this.size() == 0
    }

    abstract size(): number

    abstract toArray(): E[]

    [Symbol.iterator](): Iterator<E> {
        return new EListIterator(this)
    }

    protected abstract doGet(index: number): E

    protected abstract doAdd(e: E): void

    protected abstract doAddAll(c: Collection<E>): boolean

    protected abstract doInsert(index: number, e: E): void

    protected abstract doInsertAll(index: number, c: Collection<E>): boolean

    protected abstract doSet(index: number, e: E): E

    protected didAdd(index: number, e: E): void {
        // NOTHING
    }

    protected didRemove(index: number, e: E): void {
        // NOTHING
    }

    protected didClear(elements: E[]): void {
        for (let i = 0; i < elements.length; ++i) {
            this.didRemove(i, elements[i])
        }
    }

    protected didMove(from: number, index: number, e: E): void {
        // NOTHING
    }

    protected didSet(index: number, newE: E, oldE: E): void {
        // NOTHING
    }
    protected didChange(): void {
        // NOTHING
    }
}
