<?php

namespace App\Models;

use MongoDB\Laravel\Eloquent\Model;
use MongoDB\Laravel\Relations\BelongsTo;

class Product extends Model
{
    protected $connection = 'mongodb';
    protected $collection = 'products';

    protected $fillable = [
        'user_id',
        'product_code',
        'name',
        'image',
        'category',
        'selling_price',
        'cost_price',
        'is_active',
    ];

    protected $casts = [
        'selling_price' => 'float',
        'cost_price' => 'float',
        'is_active' => 'boolean',
    ];

    // Otomatis menyertakan field image_url saat model di-convert ke JSON/Array
    protected $appends = ['image_url'];

    const CREATED_AT = 'createdAt';
    const UPDATED_AT = 'updatedAt';

    /**
     * Relasi ke User (Kasir yang melayani/menginput)
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id', '_id');
    }

    /**
     * Accessor untuk mendapatkan full URL gambar dari folder public
     */
    public function getImageUrlAttribute(): ?string
    {
        if (!$this->image) {
            return null; // Bisa diganti asset('images/default-product.png') jika ada fallback
        }

        // Jika sudah berupa URL penuh (misal dari seeder atau CDN)
        if (filter_var($this->image, FILTER_VALIDATE_URL)) {
            return $this->image;
        }

        return asset($this->image);
    }
}
