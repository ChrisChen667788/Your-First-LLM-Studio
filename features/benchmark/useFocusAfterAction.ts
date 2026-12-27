import {useLayoutEffect,useRef,type RefObject} from "react";

// All callers request focus as part of an action that commits new content.
// A deferred animation frame can steal focus from the user's next keypress.
export function useFocusAfterAction<T extends HTMLElement>(target:RefObject<T|null>){
  const pending=useRef(false);
  useLayoutEffect(()=>{
    if(!pending.current)return;
    pending.current=false;
    target.current?.focus();
  });
  return ()=>{pending.current=true;};
}
