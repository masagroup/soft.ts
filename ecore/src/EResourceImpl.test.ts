import { instance, mock, verify, when } from "ts-mockito"
import { describe, expect, test } from "vitest"
import { EObject, EResourceImpl, EResourceListener, getEcorePackage, isEResource } from "./internal.js"

describe("EResourceImpl", () => {
    test("isEResource", () => {
        const r = new EResourceImpl()
        expect(isEResource(r)).toBe(true)

        const primitives = [42, "string", true, false, null, undefined, Symbol("sym"), 100n]
        for (const p of primitives) {
            expect(isEResource(p as any)).toBe(false)
        }
    })
    test("listeners", () => {
        const r = new EResourceImpl()
        const mockObject = mock<EObject>()
        const object = instance(mockObject)
        const mockListener = mock<EResourceListener>()
        const listener = instance(mockListener)
        r.getResourceListeners().add(listener)

        // an object of no containment: the walk of its contents reads the features of its class
        when(mockObject.eClass()).thenReturn(getEcorePackage().getEObject())
        r.attached(object)
        verify(mockListener.attached(object)).once()
        r.detached(object)
        verify(mockListener.detached(object)).once()
    })
})
