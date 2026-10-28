import torch
from torch import nn


class Student(nn.Module):
    """A small multilingual sentence encoder: factorised token table, a few transformer layers,
    mean pooling, unit-length output. The table (vocab x embed) is where most parameters sit."""

    def __init__(
        self,
        vocab: int = 48_000,
        embed: int = 256,
        hidden: int = 384,
        layers: int = 6,
        heads: int = 6,
        out: int = 384,
        max_len: int = 128,
    ):
        super().__init__()
        self.tokens = nn.Embedding(vocab, embed)
        self.up = nn.Linear(embed, hidden)
        self.positions = nn.Embedding(max_len, hidden)
        block = nn.TransformerEncoderLayer(
            hidden, heads, hidden * 4, dropout=0.0, activation="gelu",
            batch_first=True, norm_first=True,
        )
        self.encoder = nn.TransformerEncoder(block, layers, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(hidden)
        self.head = nn.Linear(hidden, out)

    def forward(self, ids: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
        """`mask` is True where a token is real. Returns unit vectors, one per sentence."""
        position = torch.arange(ids.shape[1], device=ids.device)
        x = self.up(self.tokens(ids)) + self.positions(position)
        x = self.norm(self.encoder(x, src_key_padding_mask=~mask))
        weights = mask.unsqueeze(-1).to(x.dtype)
        pooled = (x * weights).sum(1) / weights.sum(1).clamp(min=1)
        return nn.functional.normalize(self.head(pooled), dim=-1)
