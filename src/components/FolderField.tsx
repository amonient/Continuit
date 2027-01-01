import { useState } from "react";
import { asFailure, chooseFolder } from "../platform";
import { Button, TextInput, Titled } from "./fields";

interface FolderFieldProps {
  value: string;
  onChange: (folder: string) => void;
}

/** Where a new project goes. */
export function FolderField({ value, onChange }: FolderFieldProps) {
  const [problem, setProblem] = useState("");

  async function browse() {
    setProblem("");
    try {
      const chosen = await chooseFolder("Where to keep the project", value);
      if (chosen) onChange(chosen);
    } catch (error) {
      setProblem(asFailure(error).message);
    }
  }

  return (
    <Titled title="Keep it in">
      <div className="flex gap-2">
        <TextInput label="Keep it in" value={value} onChange={onChange} />
        <Button onClick={() => void browse()}>Browse</Button>
      </div>
      <p className="mt-1 text-muted">A folder with the project's name is made here.</p>
      {problem && <p className="mt-1 text-broken">{problem}</p>}
    </Titled>
  );
}
