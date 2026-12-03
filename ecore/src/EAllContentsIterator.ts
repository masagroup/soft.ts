// *****************************************************************************
// Copyright(c) 2021 MASA Group
//
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// *****************************************************************************

import { EList, EObject, EObjectList, EStructuralFeature, isEObjectInternal, isEObjectList } from "./internal.js"

// the walk of the contents of an object: its containment features from cursor, then values, the
// values left of the current feature
interface EAllContentsFrame {
    object: EObject | null
    features: readonly EStructuralFeature[]
    cursor: number
    values: readonly EObject[] | null
    index: number
}

// EAllContentsIterator walks the contents of an object, or of the roots of a resource, depth first,
// as soft.go: it reads the containment features of the class of each object, without the contents
// view and its iterator for each object visited (leaves included).
export class EAllContentsIterator implements IterableIterator<EObject> {
    private _frames: EAllContentsFrame[]
    private _resolve: boolean
    private _proper: boolean

    // the contents of object, not object itself
    static ofObject(object: EObject, resolve: boolean): EAllContentsIterator {
        return new EAllContentsIterator(newFrame(object), resolve)
    }

    // the proper contents of object, without resolving, as EMF EcoreUtil.getAllProperContents(object,
    // false): a content directly in a resource, through a cross-resource containment, is skipped with
    // its contents
    static ofObjectProper(object: EObject): EAllContentsIterator {
        return new EAllContentsIterator(newFrame(object), false, true)
    }

    // each root of a resource, then its contents
    static ofRoots(roots: EList<EObject>, resolve: boolean): EAllContentsIterator {
        const values = !resolve && isEObjectList(roots) ? (roots as EObjectList<EObject>).getUnResolvedList() : roots
        return new EAllContentsIterator({ object: null, features: [], cursor: 0, values: values.toArray().slice(), index: 0 }, resolve)
    }

    private constructor(first: EAllContentsFrame, resolve: boolean, proper: boolean = false) {
        this._frames = [first]
        this._resolve = resolve
        this._proper = proper
    }

    [Symbol.iterator](): IterableIterator<EObject> {
        return this
    }

    next(): IteratorResult<EObject> {
        const frames = this._frames
        while (frames.length > 0) {
            const child = this.nextChild(frames[frames.length - 1])
            if (child) {
                if (this._proper && isEObjectInternal(child) && child.eInternalResource()) continue
                frames.push(newFrame(child))
                return { value: child, done: false }
            }
            frames.pop()
        }
        return { value: undefined, done: true }
    }

    // nextChild returns the next content of the object of frame, null when there is none
    private nextChild(frame: EAllContentsFrame): EObject | null {
        const values = frame.values
        if (values) {
            if (frame.index < values.length) return values[frame.index++]
            frame.values = null
        }
        const object = frame.object
        if (!object) return null
        const features = frame.features
        while (frame.cursor < features.length) {
            const feature = features[frame.cursor++]
            if (feature.isMany()) {
                // eIsSet spares the list of a many-valued feature not set
                if (!object.eIsSet(feature)) continue
                let list = object.eGetResolve(feature, this._resolve) as EList<EObject>
                if (!this._resolve && isEObjectList(list)) list = (list as EObjectList<EObject>).getUnResolvedList()
                // a copy: the walk is not disturbed by a change of the list, as the contents views
                const values = list.toArray()
                if (values.length > 0) {
                    frame.values = values.slice()
                    frame.index = 1
                    return values[0]
                }
            } else {
                // a single-valued feature is read at once: not set, its value is null
                const child = object.eGetResolve(feature, this._resolve) as EObject | null
                if (child) return child
            }
        }
        return null
    }
}

function newFrame(object: EObject): EAllContentsFrame {
    return { object, features: object.eClass().getEContainmentFeatures().toArray(), cursor: 0, values: null, index: 0 }
}
